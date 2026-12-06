import React, { useEffect, useMemo, useState } from 'react';
import { CandlestickChart as CandleIcon, ChevronDown, ChevronUp, Layers, Play } from 'lucide-react';
import { BASE_EXCHANGE_HOLIDAYS, getExchangeSessionStatus } from '../shared/marketCalendar';
import {
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
  resolveStrategyLegsFromChain,
  type ResolvedStrategyLeg,
} from '../shared/optionStrategies';
import {
  formatNativePrice,
  getDerivativeSegment,
  getInstrumentExpiries,
  getOptionStrikeStep,
} from '../shared/quantEngine';
import { getIndexMeta } from '../shared/sebiRules';
import type {
  DerivativeSegment,
  ExchangeHolidayEntry,
  MarketInstrument,
  OptionChainSnapshot,
  OptionPayoffStrategyId,
  SelectedOptionContract,
} from '../shared/types';
import {
  InteractivePayoffDiagram,
  StrategyPayoffGallery,
  StrategyPayoffThumbnail,
} from './StrategyPayoffGrid';

interface OptionChainDeskProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  selectedOptionContract?: string | null;
  onSelectOptionContract?: (contract: SelectedOptionContract) => void;
  onPlaceOptionOrder: (payload: {
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    orderType: 'OPTION_CE' | 'OPTION_PE';
    customPrice: number;
    optionTag: string;
  }) => Promise<void>;
  holidays?: ExchangeHolidayEntry[];
}

type SegmentFilter = 'ALL' | DerivativeSegment;

const SEGMENT_TABS: Array<{ id: SegmentFilter; label: string }> = [
  { id: 'ALL', label: 'All Derivative Segments' },
  { id: 'EQUITY_INDEX', label: 'Equity · Index F&O' },
  { id: 'EQUITY_STOCK', label: 'Equity · Stock Futures & Options' },
  { id: 'CURRENCY', label: 'Currency Derivatives' },
  { id: 'COMMODITY', label: 'Commodity Derivatives' },
];

export const OptionChainDesk: React.FC<OptionChainDeskProps> = ({
  instruments,
  selectedSymbol,
  onSelectSymbol,
  selectedOptionContract,
  onSelectOptionContract,
  onPlaceOptionOrder,
  holidays = BASE_EXCHANGE_HOLIDAYS,
}) => {
  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>('ALL');
  const [selectedExpiry, setSelectedExpiry] = useState<string>('');
  const [chain, setChain] = useState<OptionChainSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [lotsInput, setLotsInput] = useState('1');
  const lots = Math.max(1, Math.min(100, Math.floor(Number(lotsInput) || 1)));
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [strategyPanelOpen, setStrategyPanelOpen] = useState(true);
  const [selectedStrategyId, setSelectedStrategyId] = useState<OptionPayoffStrategyId>('BULL_CALL_SPREAD');
  const [customLegs, setCustomLegs] = useState<ResolvedStrategyLeg[]>([]);
  const [deployingStrategy, setDeployingStrategy] = useState(false);

  const activeInstrument =
    instruments.find((i) => i.symbol === selectedSymbol) || instruments[0];

  const groupedUnderlyings = useMemo(() => {
    const indexFno = instruments.filter((i) => getDerivativeSegment(i) === 'EQUITY_INDEX');
    const stockSpotOptions = instruments.filter(
      (i) => getDerivativeSegment(i) === 'EQUITY_STOCK' && i.contractType !== 'FUTURES' && !i.symbol.endsWith('_FUT')
    );
    const stockFutures = instruments.filter(
      (i) => getDerivativeSegment(i) === 'EQUITY_STOCK' && (i.contractType === 'FUTURES' || i.symbol.endsWith('_FUT'))
    );
    const currencyDerivatives = instruments.filter((i) => getDerivativeSegment(i) === 'CURRENCY');
    const commodityDerivatives = instruments.filter((i) => getDerivativeSegment(i) === 'COMMODITY');
    return {
      indexFno,
      stockSpotOptions,
      stockFutures,
      currencyDerivatives,
      commodityDerivatives,
    };
  }, [instruments]);

  const segmentQuickList = useMemo(() => {
    if (segmentFilter === 'EQUITY_INDEX') return groupedUnderlyings.indexFno;
    if (segmentFilter === 'EQUITY_STOCK') {
      return [...groupedUnderlyings.stockSpotOptions, ...groupedUnderlyings.stockFutures];
    }
    if (segmentFilter === 'CURRENCY') return groupedUnderlyings.currencyDerivatives;
    if (segmentFilter === 'COMMODITY') return groupedUnderlyings.commodityDerivatives;
    return [
      ...groupedUnderlyings.indexFno.slice(0, 6),
      ...groupedUnderlyings.stockFutures.slice(0, 3),
      ...groupedUnderlyings.currencyDerivatives.slice(0, 2),
      ...groupedUnderlyings.commodityDerivatives.slice(0, 3),
    ];
  }, [segmentFilter, groupedUnderlyings]);

  const fallbackExpiries = useMemo(
    () => getInstrumentExpiries(activeInstrument),
    [activeInstrument]
  );

  const expiries = useMemo(() => {
    if (
      chain &&
      chain.underlying === activeInstrument.symbol &&
      Array.isArray(chain.availableExpiries) &&
      chain.availableExpiries.length > 0
    ) {
      return chain.availableExpiries;
    }
    return fallbackExpiries;
  }, [chain, activeInstrument.symbol, fallbackExpiries]);

  useEffect(() => {
    setSelectedExpiry('');
  }, [activeInstrument.symbol]);

  const expiry =
    expiries.find((e) => e.value === selectedExpiry) ||
    expiries[0] ||
    fallbackExpiries[0];
  const strikeStep = getOptionStrikeStep(activeInstrument);

  const formatStrike = (strike: number) => {
    const decimals = strikeStep < 0.02 ? 4 : strikeStep % 1 !== 0 ? 2 : 0;
    return strike.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  };

  const formatLtp = (val: number) => {
    const decimals = activeInstrument.price < 10 ? 4 : strikeStep <= 0.5 && activeInstrument.price < 150 ? 3 : 2;
    return val.toFixed(decimals);
  };

  const fetchOptionChain = async (expiryOverride?: string) => {
    const targetExp = expiryOverride ?? selectedExpiry;
    const params = new URLSearchParams({ symbol: activeInstrument.symbol });
    if (targetExp) {
      params.set('expiry', targetExp);
      const matched = expiries.find((e) => e.value === targetExp);
      if (matched) params.set('days', String(matched.days));
    }
    const res = await fetch(`/api/market/options?${params.toString()}`);
    if (!res.ok) return null;
    return (await res.json()) as OptionChainSnapshot;
  };

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const load = async (showSpinner: boolean) => {
      if (inFlight) return;
      inFlight = true;
      if (showSpinner) setLoading(true);
      try {
        const data = await fetchOptionChain();
        if (data && !cancelled) setChain(data);
      } finally {
        inFlight = false;
        if (showSpinner && !cancelled) setLoading(false);
      }
    };
    load(true);
    const intervalMs = activeInstrument.marketStatus === 'OPEN' ? 1000 : 15000;
    const timer = setInterval(() => load(false), intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeInstrument.symbol, activeInstrument.marketStatus, selectedExpiry]);

  const handleSyncLiveChain = async () => {
    setLoading(true);
    try {
      await fetch('/api/market/sync', { method: 'POST' });
      const data = await fetchOptionChain();
      if (data) setChain(data);
      setStatusMsg(`Live spot & ${data?.rows.length ?? 21} strikes synced for ${activeInstrument.symbol}`);
      setTimeout(() => setStatusMsg(null), 3500);
    } finally {
      setLoading(false);
    }
  };

  const executeOption = async (
    side: 'BUY' | 'SELL',
    optionType: 'CE' | 'PE',
    strike: number,
    ltp: number
  ) => {
    const qty = Math.max(1, lots * (activeInstrument.lotSize || 1));
    const activeExpLabel = chain?.expiry || expiry?.value || '';
    await onPlaceOptionOrder({
      symbol: activeInstrument.symbol,
      side,
      quantity: qty,
      orderType: optionType === 'CE' ? 'OPTION_CE' : 'OPTION_PE',
      customPrice: ltp,
      optionTag: `${strike} ${optionType} (${activeExpLabel})`,
    });
    setStatusMsg(
      `${side} ${qty} ${activeInstrument.symbol} ${strike} ${optionType} filled @ ${formatNativePrice(
        ltp,
        activeInstrument.nativeCurrency
      )} · Brokerage ₹20.00`
    );
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const deployStraddle = async () => {
    if (!chain) return;
    const atm = chain.rows.find((r) => r.isATM);
    if (!atm) return;
    const qty = Math.max(1, lots * (activeInstrument.lotSize || 1));
    const activeExpLabel = chain?.expiry || expiry?.value || '';
    await onPlaceOptionOrder({
      symbol: activeInstrument.symbol,
      side: 'BUY',
      quantity: qty,
      orderType: 'OPTION_CE',
      customPrice: atm.call.ltp,
      optionTag: `${atm.strike} CE Straddle (${activeExpLabel})`,
    });
    await onPlaceOptionOrder({
      symbol: activeInstrument.symbol,
      side: 'BUY',
      quantity: qty,
      orderType: 'OPTION_PE',
      customPrice: atm.put.ltp,
      optionTag: `${atm.strike} PE Straddle (${activeExpLabel})`,
    });
    setStatusMsg(`ATM Straddle deployed at ${atm.strike} (${qty} units each leg · Brokerage ₹20/order)`);
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const activeStrategyDef = OPTION_PAYOFF_STRATEGY_MAP[selectedStrategyId] || OPTION_PAYOFF_STRATEGIES[0];
  const nearExpiryLabel = chain?.expiry || expiry?.value || '';
  const nextExpiryLabel =
    expiries.find((e) => e.value !== nearExpiryLabel)?.value || nearExpiryLabel;

  useEffect(() => {
    if (!chain || !chain.rows || chain.rows.length === 0) {
      setCustomLegs([]);
      return;
    }
    setCustomLegs(
      resolveStrategyLegsFromChain(activeStrategyDef, chain, nearExpiryLabel, nextExpiryLabel)
    );
  }, [activeStrategyDef, chain, nearExpiryLabel, nextExpiryLabel]);

  const updateCustomLeg = (
    idx: number,
    patch: Partial<Pick<ResolvedStrategyLeg, 'side' | 'optionType' | 'strike' | 'ratio'>>
  ) => {
    setCustomLegs((prev) =>
      prev.map((leg, i) => {
        if (i !== idx) return leg;
        const nextStrike = patch.strike ?? leg.strike;
        const nextOpt = patch.optionType ?? leg.optionType;
        const matchedRow = chain?.rows.find((r) => r.strike === nextStrike);
        const liveLtp = matchedRow
          ? nextOpt === 'CE'
            ? matchedRow.call.ltp
            : matchedRow.put.ltp
          : leg.ltp;
        return {
          ...leg,
          ...patch,
          ltp: liveLtp,
        };
      })
    );
  };

  const deploySelectedStrategy = async () => {
    if (!chain || customLegs.length === 0) return;
    setDeployingStrategy(true);
    try {
      const unitLot = Math.max(1, activeInstrument.lotSize || 1);
      for (const leg of customLegs) {
        const qty = Math.max(1, lots * leg.ratio * unitLot);
        await onPlaceOptionOrder({
          symbol: activeInstrument.symbol,
          side: leg.side,
          quantity: qty,
          orderType: leg.optionType === 'CE' ? 'OPTION_CE' : 'OPTION_PE',
          customPrice: leg.ltp,
          optionTag: `${activeStrategyDef.name} · ${leg.strike} ${leg.optionType} (${leg.expiryLabel})`,
        });
      }
      const totalBrok = 20 * customLegs.length;
      setStatusMsg(
        `${activeStrategyDef.name} deployed (${customLegs.length} legs · ${lots} lot base on ${activeInstrument.symbol} · Brokerage ₹${totalBrok})`
      );
      setTimeout(() => setStatusMsg(null), 5000);
    } finally {
      setDeployingStrategy(false);
    }
  };

  const openOptionChart = (
    optionType: 'CE' | 'PE',
    strike: number,
    sideData: OptionChainSnapshot['rows'][number]['call']
  ) => {
    if (!onSelectOptionContract) return;
    onSelectOptionContract({
      contractSymbol: sideData.contractSymbol,
      underlying: chain?.underlying || activeInstrument.symbol,
      strike,
      optionType,
      expiry: chain?.expiry || expiry?.value || '01 DEC 2026',
      daysToExpiry: chain?.daysToExpiry || expiry?.days || 2,
      ltp: sideData.ltp,
      exchange: activeInstrument.exchange,
      lotSize: activeInstrument.lotSize,
      iv: sideData.iv,
      oi: sideData.oi,
      volume: sideData.volume,
    });
  };

  const formatUnderlyingOption = (inst: MarketInstrument) => {
    const nextExp = getInstrumentExpiries(inst)[0]?.value ?? '';
    return `${inst.symbol} — ${inst.name} (${inst.exchange} · Exp ${nextExp})`;
  };

  const indexSebiMeta = getIndexMeta(activeInstrument.symbol);

  return (
    <div className="space-y-4">
      {/* SEBI F&O & Index Benchmark Compliance Strip */}
      <div className="bg-amber-500/10 dark:bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-800 dark:text-slate-200">
          <span className="px-2 py-0.5 rounded bg-amber-600 text-white font-semibold text-[10px]">
            SEBI F&amp;O COMPLIANT
          </span>
          {indexSebiMeta ? (
            <span>
              <strong>{indexSebiMeta.displayName}</strong> is a non-tradable main benchmark index — trade exclusively via{' '}
              <strong>{indexSebiMeta.futuresSymbol} Futures</strong> or <strong>CE/PE Options</strong> ·{' '}
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                {indexSebiMeta.expiryCycle === 'WEEKLY_AND_MONTHLY'
                  ? `Weekly (${indexSebiMeta.expiryDay}) & Monthly Expiries Active`
                  : `Monthly Only (${indexSebiMeta.expiryDay}) — Weekly Discontinued by SEBI`}
              </span>
            </span>
          ) : (
            <span>
              <strong>{activeInstrument.symbol}</strong> regulated derivatives desk · Monthly expiry series, ₹15L min index notional &amp; 100% upfront option buyer premium enforced.
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
          Brokerage: ₹20/order · Click any strike LTP/Chart icon for Full Candlestick View
        </span>
      </div>

      {/* Derivative Segment Tabs & Quick Select */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {SEGMENT_TABS.map((seg) => {
              const active = segmentFilter === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => {
                    setSegmentFilter(seg.id);
                    if (seg.id !== 'ALL' && getDerivativeSegment(activeInstrument) !== seg.id) {
                      const first = instruments.find((i) => getDerivativeSegment(i) === seg.id);
                      if (first) onSelectSymbol(first.symbol);
                    }
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {seg.label}
                </button>
              );
            })}
          </div>
          {expiry && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {expiry.exchangeDayRule} · Step {strikeStep}
            </span>
          )}
        </div>

        {/* Underlying Quick Bar for Active Segment */}
        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800/80">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
            Contracts ({segmentQuickList.length}):
          </span>
          {segmentQuickList.map((inst) => {
            const isSel = activeInstrument.symbol === inst.symbol;
            const nextExp = getInstrumentExpiries(inst)[0]?.value ?? '';
            return (
              <button
                key={inst.symbol}
                type="button"
                onClick={() => onSelectSymbol(inst.symbol)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  isSel
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {inst.symbol}
                <span className={`ml-1.5 text-[10px] ${isSel ? 'text-blue-100' : 'text-slate-400'}`}>
                  {nextExp.slice(0, 6)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Underlying Asset (Equity F&O, Stock Futures/Options, Currency, Commodity)
              </label>
              <select
                value={activeInstrument.symbol}
                onChange={(e) => onSelectSymbol(e.target.value)}
                className="max-w-full sm:max-w-md px-3 py-2 text-sm font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {(segmentFilter === 'ALL' || segmentFilter === 'EQUITY_INDEX') && (
                  <optgroup label="Equity Derivatives — Index Futures & Options (NSE / BSE)">
                    {groupedUnderlyings.indexFno.map((inst) => (
                      <option key={inst.symbol} value={inst.symbol}>
                        {formatUnderlyingOption(inst)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {(segmentFilter === 'ALL' || segmentFilter === 'EQUITY_STOCK') && (
                  <>
                    <optgroup label="Equity Derivatives — Stock Options (NSE Spot)">
                      {groupedUnderlyings.stockSpotOptions.map((inst) => (
                        <option key={inst.symbol} value={inst.symbol}>
                          {formatUnderlyingOption(inst)}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Equity Derivatives — Stock Futures (NSE NFO)">
                      {groupedUnderlyings.stockFutures.map((inst) => (
                        <option key={inst.symbol} value={inst.symbol}>
                          {formatUnderlyingOption(inst)}
                        </option>
                      ))}
                    </optgroup>
                  </>
                )}
                {(segmentFilter === 'ALL' || segmentFilter === 'CURRENCY') && (
                  <optgroup label="Currency Derivatives (NSE-CDS)">
                    {groupedUnderlyings.currencyDerivatives.map((inst) => (
                      <option key={inst.symbol} value={inst.symbol}>
                        {formatUnderlyingOption(inst)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {(segmentFilter === 'ALL' || segmentFilter === 'COMMODITY') && (
                  <optgroup label="Commodity Derivatives (MCX)">
                    {groupedUnderlyings.commodityDerivatives.map((inst) => (
                      <option key={inst.symbol} value={inst.symbol}>
                        {formatUnderlyingOption(inst)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Expiry Series ({expiry?.kind === 'WEEKLY' ? 'Weekly' : 'Monthly'})
              </label>
              <select
                value={selectedExpiry || expiry?.value || ''}
                onChange={(e) => setSelectedExpiry(e.target.value)}
                className="px-3 py-2 text-sm font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {expiries.map((ex) => (
                  <option key={ex.value} value={ex.value}>
                    {ex.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Lots (1 Lot = {activeInstrument.lotSize} · Brokerage ₹20/order)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={lotsInput}
                onChange={(e) => setLotsInput(e.target.value)}
                onBlur={() => setLotsInput(String(lots))}
                className="w-24 px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSyncLiveChain}
              disabled={loading}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Sync Live Strikes
            </button>
            <button
              type="button"
              onClick={deployStraddle}
              disabled={!chain}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Deploy ATM Straddle
            </button>
          </div>
        </div>

        {/* Clickable Expiry Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
            Available Expiries:
          </span>
          {expiries.map((ex) => {
            const activeExp = (selectedExpiry || expiry?.value) === ex.value;
            return (
              <button
                key={ex.value}
                type="button"
                onClick={() => setSelectedExpiry(ex.value)}
                className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded transition-colors ${
                  activeExp
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {ex.value} ({ex.kind === 'WEEKLY' ? 'W' : ex.kind === 'MONTHLY' ? 'M' : 'Q'})
              </button>
            );
          })}
        </div>

        {/* SEBI Dec 7, 2026 VWAP F&O Settlement & Cut-Off Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-mono">
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
            SEBI Dec 7, 2026 F&amp;O Rule · Expiry Settlement: 3:00 PM – 3:30 PM VWAP (replaces closing auction)
          </span>
          <span className="text-blue-700 dark:text-blue-300">
            Cut-Offs: Expiring Index 3:30 PM · Non-Expiring Index &amp; Stock F&amp;O (incl. expiry days) 3:45 PM IST
          </span>
        </div>
      </div>

      {/* F&O Analytics Strip */}
      {chain && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            {(() => {
              const sess = getExchangeSessionStatus(activeInstrument.exchange, new Date(), holidays);
              return (
                <>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Spot ·{' '}
                    <span
                      className={
                        sess.isOpen
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : sess.status === 'HOLIDAY'
                          ? 'text-rose-600 dark:text-rose-400 font-medium'
                          : 'text-amber-600 dark:text-amber-400 font-medium'
                      }
                    >
                      {sess.statusLabel}
                    </span>
                  </div>
                  <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatNativePrice(chain.spotPrice, activeInstrument.nativeCurrency)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {sess.activeHoliday ? `Holiday: ${sess.activeHoliday.name}` : sess.todayHoursAMPM}
                  </div>
                </>
              );
            })()}
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Futures Price</div>
            <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
              {formatNativePrice(chain.futuresPrice, activeInstrument.nativeCurrency)}
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Futures Basis</div>
            <div
              className={`text-base font-mono tabular-nums font-semibold mt-0.5 ${
                chain.basis >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {chain.basis >= 0 ? '+' : ''}
              {chain.basis.toFixed(chain.spotPrice < 10 ? 4 : 2)}
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Put-Call Ratio</div>
            <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
              {chain.pcr.toFixed(2)}
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Max Pain Strike</div>
            <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
              {formatStrike(chain.maxPain)}
            </div>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">ATM Implied Vol</div>
            <div className="text-base font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
              {chain.atmIV.toFixed(1)}%
            </div>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* 36 Options Payoff Strategies Matrix & Live Multi-Leg Builder */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Options Strategy Builder &amp; Payoff Symbols ({OPTION_PAYOFF_STRATEGIES.length} Strategies · Bullish / Bearish / Neutral / Others)
            </h3>
            <span className="px-2 py-0.5 rounded bg-blue-600/10 text-blue-700 dark:text-blue-300 text-[11px] font-semibold">
              Active: {activeStrategyDef.name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStrategyPanelOpen((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1"
          >
            <span>{strategyPanelOpen ? 'Hide Strategy Grid' : 'Show 36 Strategy Symbols'}</span>
            {strategyPanelOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {strategyPanelOpen && (
          <div className="p-4 space-y-5">
            <StrategyPayoffGallery
              selectedStrategyId={selectedStrategyId}
              onSelectStrategy={(s) => setSelectedStrategyId(s.id)}
            />

            {chain && customLegs.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 xl:grid-cols-12 gap-4">
                <div className="xl:col-span-7 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <StrategyPayoffThumbnail strategy={activeStrategyDef} className="w-10 h-7" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {activeStrategyDef.name} · {activeInstrument.symbol} Live Payoff
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {activeStrategyDef.shortDesc} · Expiry {nearExpiryLabel}
                        </div>
                      </div>
                    </div>
                  </div>
                  <InteractivePayoffDiagram
                    legs={customLegs}
                    spotPrice={chain.spotPrice}
                    strikeStep={strikeStep}
                    lotSize={activeInstrument.lotSize || 1}
                    lots={lots}
                    ivPct={chain.atmIV || 15}
                    nativeCurrency={activeInstrument.nativeCurrency}
                  />
                </div>

                <div className="xl:col-span-5 flex flex-col justify-between space-y-3 bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Strategy Legs ({customLegs.length}) · Editable Strikes
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Brokerage ₹{20 * customLegs.length}
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                      {customLegs.map((leg, idx) => (
                        <div
                          key={leg.id}
                          className="grid grid-cols-12 gap-1.5 items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateCustomLeg(idx, { side: leg.side === 'BUY' ? 'SELL' : 'BUY' })
                            }
                            className={`col-span-2 py-1 rounded font-sans font-bold text-[10px] ${
                              leg.side === 'BUY'
                                ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-600/15 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {leg.side}
                          </button>

                          <select
                            value={leg.strike}
                            onChange={(e) => updateCustomLeg(idx, { strike: Number(e.target.value) })}
                            className="col-span-4 px-1.5 py-1 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-[11px]"
                          >
                            {chain.rows.map((r) => (
                              <option key={r.strike} value={r.strike}>
                                {formatStrike(r.strike)}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() =>
                              updateCustomLeg(idx, {
                                optionType: leg.optionType === 'CE' ? 'PE' : 'CE',
                              })
                            }
                            className={`col-span-2 py-1 rounded font-bold text-[10px] ${
                              leg.optionType === 'CE'
                                ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300'
                                : 'bg-amber-600/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {leg.optionType}
                          </button>

                          <select
                            value={leg.ratio}
                            onChange={(e) =>
                              updateCustomLeg(idx, { ratio: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="col-span-2 px-1 py-1 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-[11px]"
                          >
                            {[1, 2, 3, 4].map((r) => (
                              <option key={r} value={r}>
                                {r * lots}L
                              </option>
                            ))}
                          </select>

                          <div className="col-span-2 text-right font-semibold text-slate-900 dark:text-white text-[11px]">
                            ₹{formatLtp(leg.ltp)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={deploySelectedStrategy}
                    disabled={deployingStrategy}
                    className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {deployingStrategy
                        ? 'Executing Legs...'
                        : `Deploy ${activeStrategyDef.name} (${customLegs.length} Legs)`}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Symmetrical Option Chain Grid */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Option Chain · {activeInstrument.symbol} · {chain?.expiry || expiry?.value} · Lot {activeInstrument.lotSize}
            </h3>
            <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
              Click any CE / PE LTP to open live chart
            </span>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {loading
              ? 'Syncing live option premiums...'
              : activeInstrument.marketStatus === 'OPEN'
              ? 'Live Exchange Premiums & OI · Flat ₹20/order Brokerage (BUY & SELL)'
              : `${activeInstrument.exchange} Closed · Last Closing Settlement · ₹20/order Brokerage`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2.5 px-2 text-left font-medium">Call Action</th>
                <th className="py-2.5 px-2 text-right font-medium">Call OI</th>
                <th className="py-2.5 px-2 text-right font-medium">IV %</th>
                <th className="py-2.5 px-2 text-right font-medium">Delta</th>
                <th className="py-2.5 px-2 text-right font-medium">Theta</th>
                <th className="py-2.5 px-2 text-right font-medium">Call LTP (Chart)</th>
                <th className="py-2.5 px-3 text-center font-semibold text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800/80">
                  Strike
                </th>
                <th className="py-2.5 px-2 text-right font-medium">Put LTP (Chart)</th>
                <th className="py-2.5 px-2 text-right font-medium">Theta</th>
                <th className="py-2.5 px-2 text-right font-medium">Delta</th>
                <th className="py-2.5 px-2 text-right font-medium">IV %</th>
                <th className="py-2.5 px-2 text-right font-medium">Put OI</th>
                <th className="py-2.5 px-2 text-right font-medium">Put Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {chain?.rows.map((row) => (
                <tr
                  key={row.strike}
                  className={`transition-colors ${
                    row.isATM
                      ? 'bg-blue-50/70 dark:bg-blue-950/25'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <td className="py-2 px-2 text-left whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => executeOption('BUY', 'CE', row.strike, row.call.ltp)}
                        className="px-2 py-1 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white transition-colors font-sans font-semibold"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => executeOption('SELL', 'CE', row.strike, row.call.ltp)}
                        className="px-2 py-1 rounded bg-rose-600/15 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white transition-colors font-sans font-semibold"
                      >
                        S
                      </button>
                    </div>
                  </td>
                  <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                    {(row.call.oi / 1000).toFixed(1)}K
                  </td>
                  <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                    {row.call.iv.toFixed(1)}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                    {row.call.delta.toFixed(2)}
                  </td>
                  <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                    {row.call.theta.toFixed(2)}
                  </td>
                  <td className="py-1.5 px-2 text-right">
                    <button
                      type="button"
                      title={`Open ${activeInstrument.symbol} ${formatStrike(row.strike)} CE Candlestick Chart`}
                      onClick={() => openOptionChart('CE', row.strike, row.call)}
                      className={`group inline-flex items-center justify-end gap-1.5 px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                        selectedOptionContract === row.call.contractSymbol
                          ? 'bg-blue-600 text-white ring-1 ring-blue-500'
                          : 'text-slate-900 dark:text-white hover:bg-blue-600/15 hover:text-blue-600 dark:hover:text-blue-400'
                      }`}
                    >
                      <CandleIcon
                        className={`w-3 h-3 transition-opacity ${
                          selectedOptionContract === row.call.contractSymbol
                            ? 'opacity-100'
                            : 'opacity-40 group-hover:opacity-100'
                        }`}
                      />
                      <span>{formatLtp(row.call.ltp)}</span>
                    </button>
                  </td>
                  <td className="py-2 px-3 text-center font-semibold text-slate-900 dark:text-white bg-slate-100/80 dark:bg-slate-800/60">
                    {formatStrike(row.strike)}
                    {row.isATM ? ' ATM' : ''}
                  </td>
                  <td className="py-1.5 px-2 text-right">
                    <button
                      type="button"
                      title={`Open ${activeInstrument.symbol} ${formatStrike(row.strike)} PE Candlestick Chart`}
                      onClick={() => openOptionChart('PE', row.strike, row.put)}
                      className={`group inline-flex items-center justify-end gap-1.5 px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                        selectedOptionContract === row.put.contractSymbol
                          ? 'bg-blue-600 text-white ring-1 ring-blue-500'
                          : 'text-slate-900 dark:text-white hover:bg-blue-600/15 hover:text-blue-600 dark:hover:text-blue-400'
                      }`}
                    >
                      <CandleIcon
                        className={`w-3 h-3 transition-opacity ${
                          selectedOptionContract === row.put.contractSymbol
                            ? 'opacity-100'
                            : 'opacity-40 group-hover:opacity-100'
                        }`}
                      />
                      <span>{formatLtp(row.put.ltp)}</span>
                    </button>
                  </td>
                  <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                    {row.put.theta.toFixed(2)}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                    {row.put.delta.toFixed(2)}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                    {row.put.iv.toFixed(1)}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                    {(row.put.oi / 1000).toFixed(1)}K
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => executeOption('BUY', 'PE', row.strike, row.put.ltp)}
                        className="px-2 py-1 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white transition-colors font-sans font-semibold"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => executeOption('SELL', 'PE', row.strike, row.put.ltp)}
                        className="px-2 py-1 rounded bg-rose-600/15 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white transition-colors font-sans font-semibold"
                      >
                        S
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

