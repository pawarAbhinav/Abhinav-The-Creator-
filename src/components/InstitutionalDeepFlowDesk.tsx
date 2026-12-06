import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart2,
  Building2,
  Coins,
  Crosshair,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { formatPointDiff } from '../shared/quantEngine';
import type {
  CommodityMarketFlowItem,
  DerivativesBuildup,
  InstitutionalDeepSnapshot,
  MarketInstrument,
  ParticipantDerivativesRow,
  StockInstitutionalDeal,
  UnderlyingSupplyDemandDetail,
} from '../shared/types';

type DeepSubTab =
  | 'PARTICIPANT_MATRIX'
  | 'STOCK_DEALS'
  | 'STRIKE_ZONES'
  | 'COMMODITIES_FLOW';

interface InstitutionalDeepFlowDeskProps {
  deepSnapshot: InstitutionalDeepSnapshot | null;
  loading: boolean;
  instruments: MarketInstrument[];
  onRefresh: () => void;
  onPlotZonesOnChart?: (payload: {
    symbol: string;
    label: string;
    spotPrice: number;
    demandZone: { low: number; high: number };
    supplyZone: { low: number; high: number };
  }) => void;
  onOpenOptionChain?: (symbol: string) => void;
}

function fmtInt(n: number | null | undefined, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const sign = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : n < 0 ? '-' : '';
  return `${sign}${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
}

function fmtCr(n: number | null | undefined, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const sign = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : n < 0 ? '-' : '';
  return `${sign}₹${Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Cr`;
}

function fmtPrice(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildupBadge(b: DerivativesBuildup): { label: string; cls: string } {
  switch (b) {
    case 'LONG_BUILDUP':
      return {
        label: 'Long Buildup (Demand)',
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      };
    case 'SHORT_BUILDUP':
      return {
        label: 'Short Buildup (Supply)',
        cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'SHORT_COVERING':
      return {
        label: 'Short Covering',
        cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
      };
    case 'LONG_UNWINDING':
      return {
        label: 'Long Unwinding',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    default:
      return {
        label: 'Neutral',
        cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
      };
  }
}

export const InstitutionalDeepFlowDesk: React.FC<InstitutionalDeepFlowDeskProps> = ({
  deepSnapshot,
  loading,
  instruments,
  onRefresh,
  onPlotZonesOnChart,
  onOpenOptionChain,
}) => {
  const [subTab, setSubTab] = useState<DeepSubTab>('PARTICIPANT_MATRIX');

  // Sub-tab 1: Participant Matrix controls
  const [selectedSessionIdx, setSelectedSessionIdx] = useState(0);
  const [participantMetric, setParticipantMetric] = useState<'OI' | 'VOLUME'>('OI');

  // Sub-tab 2: Bulk & Block Deals controls
  const [dealClassFilter, setDealClassFilter] = useState<'ALL' | 'FII' | 'DII' | 'BLOCK' | 'BULK'>('ALL');
  const [dealSearch, setDealSearch] = useState('');

  // Sub-tab 3: Strike-by-Strike Supply/Demand Finder controls
  const [selectedStrikeSym, setSelectedStrikeSym] = useState<string>('NIFTY50');
  const [strikeSymSearch, setStrikeSymSearch] = useState('');
  const [selectedExpiry, setSelectedExpiry] = useState<string>('');
  const [strikeDetail, setStrikeDetail] = useState<UnderlyingSupplyDemandDetail | null>(null);
  const [strikeLoading, setStrikeLoading] = useState(false);

  // Sub-tab 4: Commodities selected item
  const [selectedCommSym, setSelectedCommSym] = useState<string>('GOLD');

  const activeSession =
    deepSnapshot?.participantSessions?.[selectedSessionIdx] ??
    deepSnapshot?.participantSessions?.[0] ??
    null;

  const participantRows: ParticipantDerivativesRow[] = useMemo(() => {
    if (!activeSession) return [];
    return participantMetric === 'OI'
      ? activeSession.openInterest
      : activeSession.tradingVolume;
  }, [activeSession, participantMetric]);

  const fiiRow = participantRows.find((r) => r.clientType === 'FII') ?? null;
  const diiRow = participantRows.find((r) => r.clientType === 'DII') ?? null;

  const filteredDeals = useMemo(() => {
    const list = deepSnapshot?.bulkBlockDeals ?? [];
    return list.filter((d) => {
      if (dealClassFilter === 'FII' && d.participantClass !== 'FII') return false;
      if (dealClassFilter === 'DII' && d.participantClass !== 'DII') return false;
      if (dealClassFilter === 'BLOCK' && d.dealType !== 'BLOCK') return false;
      if (dealClassFilter === 'BULK' && d.dealType !== 'BULK') return false;
      if (dealSearch.trim()) {
        const q = dealSearch.trim().toLowerCase();
        return (
          d.symbol.toLowerCase().includes(q) ||
          d.companyName.toLowerCase().includes(q) ||
          d.clientName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [deepSnapshot, dealClassFilter, dealSearch]);

  const filteredIndexStocks = useMemo(() => {
    const indices = deepSnapshot?.availableIndices ?? [];
    const stocks = deepSnapshot?.availableStocks ?? [];
    const q = strikeSymSearch.trim().toLowerCase();
    return {
      indices: q ? indices.filter((i) => i.symbol.toLowerCase().includes(q)) : indices,
      stocks: q ? stocks.filter((s) => s.symbol.toLowerCase().includes(q)) : stocks,
    };
  }, [deepSnapshot, strikeSymSearch]);

  useEffect(() => {
    let cancelled = false;
    const loadSymbol = async () => {
      setStrikeLoading(true);
      try {
        const params = new URLSearchParams();
        if (selectedExpiry) params.set('expiry', selectedExpiry);
        const qs = params.toString();
        const res = await fetch(
          `/api/fii-dii/symbol/${encodeURIComponent(selectedStrikeSym)}${qs ? `?${qs}` : ''}`
        );
        if (!res.ok) {
          if (!cancelled) setStrikeDetail(null);
          return;
        }
        const data = (await res.json()) as UnderlyingSupplyDemandDetail;
        if (!cancelled) setStrikeDetail(data);
      } catch {
        if (!cancelled) setStrikeDetail(null);
      } finally {
        if (!cancelled) setStrikeLoading(false);
      }
    };
    loadSymbol();
    return () => {
      cancelled = true;
    };
  }, [selectedStrikeSym, selectedExpiry]);

  const activeCommodity: CommodityMarketFlowItem | null = useMemo(() => {
    const list = deepSnapshot?.commodities ?? [];
    return list.find((c) => c.symbol === selectedCommSym) ?? list[0] ?? null;
  }, [deepSnapshot, selectedCommSym]);

  const canPlotSymbolOnChart = (sym: string) =>
    instruments.some((i) => i.symbol === sym || i.symbol === `${sym}_FUT` || (sym === 'GOLD' && i.symbol === 'MCXGOLD') || (sym === 'SILVER' && i.symbol === 'MCXSILVER'));

  const resolveChartSymbol = (sym: string): string => {
    if (instruments.some((i) => i.symbol === sym)) return sym;
    if (sym === 'GOLD') return 'MCXGOLD';
    if (sym === 'SILVER') return 'MCXSILVER';
    return sym;
  };

  const inspectDealInFinder = (deal: StockInstitutionalDeal) => {
    setSelectedStrikeSym(deal.symbol);
    setSelectedExpiry('');
    setSubTab('STRIKE_ZONES');
  };

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Crosshair className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Deep Institutional Positions, Stock/Index F&amp;O Strikes, Commodities &amp; Supply/Demand Finder
            </h3>
            {deepSnapshot?.tradeDate && (
              <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[10px] font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                Live Market: {deepSnapshot.tradeDate}
              </span>
            )}
            {deepSnapshot?.bhavCopyTradeDate && deepSnapshot.bhavCopyTradeDate !== deepSnapshot.tradeDate && (
              <span className="px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                FII/DII EOD: {deepSnapshot.bhavCopyTradeDate}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Sources: {deepSnapshot?.sources.join(' · ') || 'NiftyTrader + Moneycontrol FII/DII Matrix · Bulk/Block Deals · NSE & BSE Live Option Chain + Futures · MCX Live Commodities'}.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-700 text-white flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Syncing NSE/MCX...' : 'Sync Deep Data'}</span>
        </button>
      </div>

      {/* 4 Deep Analytical Mode Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
        {(
          [
            {
              id: 'PARTICIPANT_MATRIX',
              title: '1. FII & DII F&O Matrix',
              desc: 'Index & Stock Call Buy/Sell, Put Buy/Sell, Futures Long/Short',
              Icon: Layers,
            },
            {
              id: 'STOCK_DEALS',
              title: '2. Particular Stock Buy / Sell',
              desc: `NSE Bulk & Block Deals (${deepSnapshot?.bulkBlockDeals.length ?? 0} deals) + Cash VWAP Zones`,
              Icon: Building2,
            },
            {
              id: 'STRIKE_ZONES',
              title: '3. Every Index & Stock Strike Zones',
              desc: `${(deepSnapshot?.availableIndices.length ?? 0) + (deepSnapshot?.availableStocks.length ?? 0)} Underlyings · CE/PE Strike Supply & Demand`,
              Icon: BarChart2,
            },
            {
              id: 'COMMODITIES_FLOW',
              title: '4. MCX Commodities Buy/Sell & Zones',
              desc: `${deepSnapshot?.commodities.length ?? 0} Commodities · Buy vs Sell Qty, OI, Turnover & Strike Map`,
              Icon: Coins,
            },
          ] as Array<{
            id: DeepSubTab;
            title: string;
            desc: string;
            Icon: React.ComponentType<{ className?: string }>;
          }>
        ).map(({ id, title, desc, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                active
                  ? 'bg-cyan-600/10 border-cyan-500 text-slate-900 dark:text-white'
                  : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-500/40'
              }`}
            >
              <Icon
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  active ? 'text-cyan-600 dark:text-cyan-400' : 'text-slate-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{title}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* TAB 1: NSE CLEARING PARTICIPANT MATRIX (FII / DII / PRO / CLIENT) */}
      {subTab === 'PARTICIPANT_MATRIX' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['OI', 'Open Interest (Contracts)'],
                    ['VOLUME', 'Daily Trading Volume (Contracts)'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setParticipantMetric(m)}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      participantMetric === m
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {deepSnapshot?.participantSessions && deepSnapshot.participantSessions.length > 0 && (
                <select
                  aria-label="Select Participant Session Date"
                  value={selectedSessionIdx}
                  onChange={(e) => setSelectedSessionIdx(Number(e.target.value))}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-100"
                >
                  {deepSnapshot.participantSessions.map((s, idx) => (
                    <option key={s.date} value={idx}>
                      {s.displayDate}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {activeSession?.turnoverCr && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                <span className="text-slate-500 dark:text-slate-400">FII Turnover:</span>
                <span>Idx Fut {fmtCr(activeSession.turnoverCr.fiiIndexFuturesCr, true)}</span>
                <span>· Idx Opt {fmtCr(activeSession.turnoverCr.fiiIndexOptionsCr, true)}</span>
                <span>· Stk Fut {fmtCr(activeSession.turnoverCr.fiiStockFuturesCr, true)}</span>
                <span>· Stk Opt {fmtCr(activeSession.turnoverCr.fiiStockOptionsCr, true)}</span>
              </div>
            )}
          </div>

          {/* FII & DII Institutional Call/Put/Futures Directional Cards */}
          {fiiRow && (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  FII Index Futures{activeSession?.fiiOptionDeltas?.indexFutOiValueCr ? ` (₹${fmtInt(activeSession.fiiOptionDeltas.indexFutOiValueCr)} Cr OI)` : ''}
                </div>
                <div className="text-xs font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                  Buy {fmtInt(fiiRow.futureIndexLong)} / Sell {fmtInt(fiiRow.futureIndexShort)}
                </div>
                <div
                  className={`text-[11px] font-mono font-semibold mt-0.5 ${
                    fiiRow.futureIndexNet >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  Net {fmtInt(fiiRow.futureIndexNet, true)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  FII Index Options CALL{activeSession?.sourceNote ? ' (Daily OI Chg)' : ''}
                </div>
                <div className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  Call Buy: {fmtInt(fiiRow.optionIndexCallLong, Boolean(activeSession?.sourceNote))}
                </div>
                <div className="text-[11px] font-mono font-semibold text-rose-600 dark:text-rose-400">
                  Call Sell: {fmtInt(fiiRow.optionIndexCallShort, Boolean(activeSession?.sourceNote))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  FII Index Options PUT{activeSession?.sourceNote ? ' (Daily OI Chg)' : ''}
                </div>
                <div className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                  Put Buy: {fmtInt(fiiRow.optionIndexPutLong, Boolean(activeSession?.sourceNote))}
                </div>
                <div className="text-[11px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  Put Sell: {fmtInt(fiiRow.optionIndexPutShort, Boolean(activeSession?.sourceNote))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  FII Stock Futures{activeSession?.fiiOptionDeltas?.stockFutOiValueCr ? ` (₹${fmtInt(activeSession.fiiOptionDeltas.stockFutOiValueCr)} Cr OI)` : ''}
                </div>
                <div className="text-xs font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                  Buy {fmtInt(fiiRow.futureStockLong)} / Sell {fmtInt(fiiRow.futureStockShort)}
                </div>
                <div
                  className={`text-[11px] font-mono font-semibold mt-0.5 ${
                    fiiRow.futureStockNet >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  Net {fmtInt(fiiRow.futureStockNet, true)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {activeSession?.turnoverCr ? 'FII Cash & F&O Segment Net' : 'FII Stock Options CALL / PUT'}
                </div>
                {activeSession?.turnoverCr && !fiiRow.optionStockCallLong ? (
                  <>
                    <div className="text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      Cash {fmtCr(activeSession.turnoverCr.fiiCashNetCr, true)}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      Stk Fut {fmtCr(activeSession.turnoverCr.fiiStockFuturesCr, true)} · Stk Opt {fmtCr(activeSession.turnoverCr.fiiStockOptionsCr, true)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      CE Buy {fmtInt(fiiRow.optionStockCallLong)} · Sell {fmtInt(fiiRow.optionStockCallShort)}
                    </div>
                    <div className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-400">
                      PE Buy {fmtInt(fiiRow.optionStockPutLong)} · Sell {fmtInt(fiiRow.optionStockPutShort)}
                    </div>
                  </>
                )}
              </div>

              {(diiRow || activeSession?.turnoverCr) && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    {diiRow ? 'DII Stock Fut & Options' : 'DII Cash & FII Idx Options Net'}
                  </div>
                  {diiRow ? (
                    <>
                      <div className="text-[11px] font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        Stk Fut Net: {fmtInt(diiRow.futureStockNet, true)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        Stk CE Sell: {fmtInt(diiRow.optionStockCallShort)} (Covered Calls)
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[11px] font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        DII Cash: {fmtCr(activeSession?.turnoverCr?.diiCashNetCr, true)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        Idx Opt: {fmtCr(activeSession?.turnoverCr?.fiiIndexOptionsCr, true)}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Full NSE Clearing Participant Table */}
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-2.5 text-left font-semibold">Participant</th>
                  <th className="py-2 px-2 text-right">Idx Fut Long</th>
                  <th className="py-2 px-2 text-right">Idx Fut Short</th>
                  <th className="py-2 px-2 text-right">Stk Fut Long</th>
                  <th className="py-2 px-2 text-right">Stk Fut Short</th>
                  <th className="py-2 px-2 text-right">Idx Call Buy</th>
                  <th className="py-2 px-2 text-right">Idx Call Sell</th>
                  <th className="py-2 px-2 text-right">Idx Put Buy</th>
                  <th className="py-2 px-2 text-right">Idx Put Sell</th>
                  <th className="py-2 px-2 text-right">Stk Call Buy</th>
                  <th className="py-2 px-2 text-right">Stk Call Sell</th>
                  <th className="py-2 px-2 text-right">Stk Put Buy</th>
                  <th className="py-2 px-2 text-right">Stk Put Sell</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {participantRows.map((row) => (
                  <tr
                    key={row.clientType}
                    className={
                      row.clientType === 'FII'
                        ? 'bg-cyan-500/5 font-semibold'
                        : row.clientType === 'DII'
                        ? 'bg-emerald-500/5 font-semibold'
                        : row.clientType === 'TOTAL'
                        ? 'bg-slate-100/80 dark:bg-slate-900/80 font-bold'
                        : ''
                    }
                  >
                    <td className="py-2 px-2.5 font-sans font-bold text-slate-900 dark:text-white">
                      {row.clientType}
                    </td>
                    <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400">
                      {fmtInt(row.futureIndexLong)}
                    </td>
                    <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                      {fmtInt(row.futureIndexShort)}
                    </td>
                    <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400">
                      {fmtInt(row.futureStockLong)}
                    </td>
                    <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                      {fmtInt(row.futureStockShort)}
                    </td>
                    <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400">
                      {fmtInt(row.optionIndexCallLong)}
                    </td>
                    <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                      {fmtInt(row.optionIndexCallShort)}
                    </td>
                    <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                      {fmtInt(row.optionIndexPutLong)}
                    </td>
                    <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400">
                      {fmtInt(row.optionIndexPutShort)}
                    </td>
                    <td className="py-2 px-2 text-right">{fmtInt(row.optionStockCallLong)}</td>
                    <td className="py-2 px-2 text-right">{fmtInt(row.optionStockCallShort)}</td>
                    <td className="py-2 px-2 text-right">{fmtInt(row.optionStockPutLong)}</td>
                    <td className="py-2 px-2 text-right">{fmtInt(row.optionStockPutShort)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>
              <strong>Exchange Disclosure Note:</strong>{' '}
              {activeSession?.sourceNote
                ? `${activeSession.sourceNote} Inspect Tabs 2 & 3 for stock-level Bulk/Block deals and live upcoming expiry Call/Put strike Supply & Demand walls.`
                : 'NSE & BSE publish client-category flows (FII, DII, Pro, Client) at segment level (Index Fut/Opt & Stock Fut/Opt), and disclose individual institution names in Cash Bulk & Block Deals. Use Tabs 2 & 3 below to inspect exact stock-level deals and strike-level Call/Put Supply & Demand walls.'}
            </span>
          </div>
        </div>
      )}

      {/* TAB 2: PARTICULAR STOCK INSTITUTIONAL BUY & SELL (NSE BULK & BLOCK DEALS) */}
      {subTab === 'STOCK_DEALS' && (
        <div className="space-y-3">
          {/* Top Stock Demand/Supply Aggregated Zones */}
          {deepSnapshot?.stockDealZones && deepSnapshot.stockDealZones.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
              {deepSnapshot.stockDealZones.slice(0, 8).map((z) => (
                <button
                  key={z.symbol}
                  type="button"
                  onClick={() => {
                    setSelectedStrikeSym(z.symbol);
                    setSelectedExpiry('');
                    setSubTab('STRIKE_ZONES');
                  }}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/60 text-left transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {z.symbol}
                    </span>
                    <span
                      className={`text-[11px] font-mono font-bold ${
                        z.netValueCr >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      Net {fmtCr(z.netValueCr, true)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">{z.companyName}</div>
                  <div className="grid grid-cols-2 gap-1 text-[10px] font-mono pt-1 border-t border-slate-200/70 dark:border-slate-800">
                    <div className="text-emerald-600 dark:text-emerald-400">
                      Demand: {z.demandAvgPriceINR ? fmtPrice(z.demandAvgPriceINR) : '—'}
                    </div>
                    <div className="text-rose-600 dark:text-rose-400 text-right">
                      Supply: {z.supplyAvgPriceINR ? fmtPrice(z.supplyAvgPriceINR) : '—'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={dealSearch}
                onChange={(e) => setDealSearch(e.target.value)}
                placeholder="Search stock symbol, company, FII / Mutual Fund client..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  ['ALL', 'All Deals'],
                  ['FII', 'FII / FPI Only'],
                  ['DII', 'DII / MF Only'],
                  ['BLOCK', 'Block Deals'],
                  ['BULK', 'Bulk Deals'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDealClassFilter(k)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold ${
                    dealClassFilter === k
                      ? 'bg-slate-900 dark:bg-cyan-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Bulk & Block Deals Ledger */}
          <div className="overflow-x-auto max-h-[460px] border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 text-left font-medium">Stock / Date</th>
                  <th className="py-2.5 px-3 text-left font-medium">Type</th>
                  <th className="py-2.5 px-3 text-left font-medium">Institution / Client</th>
                  <th className="py-2.5 px-3 text-left font-medium">Side</th>
                  <th className="py-2.5 px-3 text-right font-medium">Qty Traded</th>
                  <th className="py-2.5 px-3 text-right font-medium">Deal Price (Zone)</th>
                  <th className="py-2.5 px-3 text-right font-medium">Trading Value</th>
                  <th className="py-2.5 px-3 text-right font-medium">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {filteredDeals.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center font-sans text-slate-500">
                      No institutional stock deals match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredDeals.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3 font-sans">
                        <div className="font-bold text-slate-900 dark:text-white">{d.symbol}</div>
                        <div className="text-[10px] text-slate-500 truncate max-w-[190px]">
                          {d.companyName} · {d.date}
                        </div>
                      </td>
                      <td className="py-2 px-3 font-sans whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            d.dealType === 'BLOCK'
                              ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {d.dealType}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-sans">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              d.participantClass === 'FII'
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                                : d.participantClass === 'DII'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-500/15 text-slate-500'
                            }`}
                          >
                            {d.participantClass}
                          </span>
                          <span className="text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                            {d.clientName}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            d.side === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {d.side} {d.side === 'BUY' ? '(Demand)' : '(Supply)'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                        {fmtInt(d.quantity)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-900 dark:text-white">
                        {fmtPrice(d.priceINR)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                        {fmtCr(d.valueCr)}
                      </td>
                      <td className="py-2 px-3 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => inspectDealInFinder(d)}
                          className="px-2 py-1 rounded bg-cyan-600/15 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-600/25 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          Zones <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: EVERY INDEX & EVERY F&O STOCK STRIKE-BY-STRIKE SUPPLY & DEMAND FINDER */}
      {subTab === 'STRIKE_ZONES' && (
        <div className="space-y-4">
          {/* Index & Stock Selector Bar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="lg:col-span-4">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Filter or Lookup Any NSE F&amp;O Symbol
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={strikeSymSearch}
                    onChange={(e) => setStrikeSymSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && strikeSymSearch.trim()) {
                        setSelectedStrikeSym(strikeSymSearch.trim().toUpperCase());
                        setSelectedExpiry('');
                      }
                    }}
                    placeholder="Type e.g. NIFTY50, RELIANCE, HAL, ABCAPITAL..."
                    className="w-full h-8 pl-8 pr-3 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                {strikeSymSearch.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStrikeSym(strikeSymSearch.trim().toUpperCase());
                      setSelectedExpiry('');
                    }}
                    className="h-8 px-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                  >
                    Load
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-4">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Select Underlying ({(deepSnapshot?.availableIndices.length ?? 0) + (deepSnapshot?.availableStocks.length ?? 0)} Live Symbols)
              </label>
              <select
                value={selectedStrikeSym}
                onChange={(e) => {
                  setSelectedStrikeSym(e.target.value);
                  setSelectedExpiry('');
                }}
                className="w-full h-8 px-2.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {filteredIndexStocks.indices.length > 0 && (
                  <optgroup label="Indian Benchmark Indices (NSE + BSE)">
                    {filteredIndexStocks.indices.map((i) => (
                      <option key={i.symbol} value={i.symbol}>
                        {i.symbol} · Spot ₹{i.spotPrice.toLocaleString('en-IN')} · Sup {i.topSupplyStrike ?? '—'} / Dem {i.topDemandStrike ?? '—'}
                      </option>
                    ))}
                  </optgroup>
                )}
                {filteredIndexStocks.stocks.length > 0 && (
                  <optgroup label="NSE F&O Stocks (Sorted by Turnover)">
                    {filteredIndexStocks.stocks.map((s) => (
                      <option key={s.symbol} value={s.symbol}>
                        {s.symbol} · ₹{s.spotPrice.toLocaleString('en-IN')} · {fmtCr(s.totalTradedValueCr)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {!filteredIndexStocks.indices.some((i) => i.symbol === selectedStrikeSym) &&
                  !filteredIndexStocks.stocks.some((s) => s.symbol === selectedStrikeSym) && (
                    <option value={selectedStrikeSym}>{selectedStrikeSym} (Custom Lookup)</option>
                  )}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Upcoming Expiry ({strikeDetail?.availableExpiries.length ?? 0})
              </label>
              <select
                value={strikeDetail?.activeExpiry || selectedExpiry}
                onChange={(e) => setSelectedExpiry(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {(strikeDetail?.availableExpiries ?? []).map((exp) => (
                  <option key={exp} value={exp}>
                    {exp}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2 flex items-center gap-1.5">
              {strikeDetail &&
                strikeDetail.demandZones[0] &&
                strikeDetail.supplyZones[0] &&
                onPlotZonesOnChart &&
                canPlotSymbolOnChart(strikeDetail.symbol) && (
                  <button
                    type="button"
                    onClick={() =>
                      onPlotZonesOnChart({
                        symbol: resolveChartSymbol(strikeDetail.symbol),
                        label: `${strikeDetail.symbol} Institutional Call/Put Walls`,
                        spotPrice: strikeDetail.spotPrice,
                        demandZone: {
                          low: strikeDetail.demandZones[0].zoneLow,
                          high: strikeDetail.demandZones[0].zoneHigh,
                        },
                        supplyZone: {
                          low: strikeDetail.supplyZones[0].zoneLow,
                          high: strikeDetail.supplyZones[0].zoneHigh,
                        },
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold whitespace-nowrap"
                  >
                    Plot Zones on Chart
                  </button>
                )}
              {strikeDetail && onOpenOptionChain && canPlotSymbolOnChart(strikeDetail.symbol) && (
                <button
                  type="button"
                  onClick={() => onOpenOptionChain(resolveChartSymbol(strikeDetail.symbol))}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  F&amp;O Desk
                </button>
              )}
            </div>
          </div>

          {strikeLoading && !strikeDetail ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading strike-by-strike Option &amp; Futures flow for {selectedStrikeSym}...
            </div>
          ) : !strikeDetail ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Select any Index or F&amp;O Stock to inspect Call/Put OI, trading amount, and Supply/Demand zones.
            </div>
          ) : (
            <>
              {/* Supply & Demand Zone Highlight Cards + Metrics */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                {/* Primary Supply Zone */}
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                    <span>PRIMARY SUPPLY ZONE (Call Resistance)</span>
                    <TrendingDown className="w-3.5 h-3.5" />
                  </div>
                  {strikeDetail.supplyZones[0] ? (
                    <>
                      <div className="text-base font-mono font-bold text-slate-900 dark:text-white">
                        Strike {fmtPrice(strikeDetail.supplyZones[0].strikePrice)} CE
                      </div>
                      <div className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                        Zone: {fmtPrice(strikeDetail.supplyZones[0].zoneLow)} –{' '}
                        {fmtPrice(strikeDetail.supplyZones[0].zoneHigh)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        OI {fmtInt(strikeDetail.supplyZones[0].openInterest)} · Vol{' '}
                        {fmtInt(strikeDetail.supplyZones[0].volumeContracts)} · Val{' '}
                        {fmtCr(strikeDetail.supplyZones[0].tradingValueCr)}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-slate-500">No Call Wall detected</div>
                  )}
                </div>

                {/* Primary Demand Zone */}
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                    <span>PRIMARY DEMAND ZONE (Put Support)</span>
                    <TrendingUp className="w-3.5 h-3.5" />
                  </div>
                  {strikeDetail.demandZones[0] ? (
                    <>
                      <div className="text-base font-mono font-bold text-slate-900 dark:text-white">
                        Strike {fmtPrice(strikeDetail.demandZones[0].strikePrice)} PE
                      </div>
                      <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                        Zone: {fmtPrice(strikeDetail.demandZones[0].zoneLow)} –{' '}
                        {fmtPrice(strikeDetail.demandZones[0].zoneHigh)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        OI {fmtInt(strikeDetail.demandZones[0].openInterest)} · Vol{' '}
                        {fmtInt(strikeDetail.demandZones[0].volumeContracts)} · Val{' '}
                        {fmtCr(strikeDetail.demandZones[0].tradingValueCr)}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-slate-500">No Put Wall detected</div>
                  )}
                </div>

                {/* Spot / Max Pain / PCR */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                    {strikeDetail.symbol} Spot · Max Pain · PCR
                  </div>
                  <div className="text-base font-mono font-bold text-slate-900 dark:text-white">
                    Spot {fmtPrice(strikeDetail.spotPrice)} · Pain {fmtPrice(strikeDetail.maxPainStrike)}
                  </div>
                  <div className="text-[11px] font-mono text-cyan-600 dark:text-cyan-400">
                    PCR (OI): {strikeDetail.pcrByOI.toFixed(2)} · PCR (Vol):{' '}
                    {strikeDetail.pcrByVolume.toFixed(2)}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    Lot {strikeDetail.lotSize} · {strikeDetail.tradeDate}
                  </div>
                </div>

                {/* Total Trading Amount Breakdown */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                    Segment Turnover ({strikeDetail.activeExpiry || 'All'})
                  </div>
                  <div className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    CE Amount: {fmtCr(strikeDetail.totalCallValueCr)}
                  </div>
                  <div className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                    PE Amount: {fmtCr(strikeDetail.totalPutValueCr)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    Futures Amount: {fmtCr(strikeDetail.totalFuturesValueCr)}
                  </div>
                </div>
              </div>

              {/* Futures Contracts Breakdown (Index Futures / Stock Futures) */}
              {strikeDetail.futures.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-left font-medium">Futures Contract</th>
                        <th className="py-2 px-3 text-left font-medium">Expiry</th>
                        <th className="py-2 px-3 text-right font-medium">Fut Close</th>
                        <th className="py-2 px-3 text-right font-medium">High / Low</th>
                        <th className="py-2 px-3 text-right font-medium">Volume (Cts)</th>
                        <th className="py-2 px-3 text-right font-medium">Open Interest</th>
                        <th className="py-2 px-3 text-right font-medium">OI Change</th>
                        <th className="py-2 px-3 text-right font-medium">Trading Amount</th>
                        <th className="py-2 px-3 text-right font-medium">Buildup</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                      {strikeDetail.futures.map((f) => {
                        const badge = buildupBadge(f.buildup);
                        return (
                          <tr key={f.contractName}>
                            <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                              {f.contractName}
                            </td>
                            <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{f.expiry}</td>
                            <td className="py-2 px-3 text-right font-semibold text-slate-900 dark:text-white">
                              {fmtPrice(f.closePrice)}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-500">
                              {fmtPrice(f.highPrice)} / {fmtPrice(f.lowPrice)}
                            </td>
                            <td className="py-2 px-3 text-right">{fmtInt(f.volumeContracts)}</td>
                            <td className="py-2 px-3 text-right">{fmtInt(f.openInterest)}</td>
                            <td
                              className={`py-2 px-3 text-right font-semibold ${
                                f.oiChange >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {fmtInt(f.oiChange, true)}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                              {fmtCr(f.tradingValueCr)}
                            </td>
                            <td className="py-2 px-3 text-right font-sans">
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Strike-by-Strike Call (CE) vs Put (PE) Volume, OI & Trading Amount Table */}
              {strikeDetail.strikes.length > 0 && (
                <div className="overflow-x-auto max-h-[440px] border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-[11px]">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-2 text-right font-medium text-emerald-700 dark:text-emerald-300">
                          CE Amount
                        </th>
                        <th className="py-2 px-2 text-right font-medium text-emerald-700 dark:text-emerald-300">
                          CE Vol
                        </th>
                        <th className="py-2 px-2 text-right font-medium text-emerald-700 dark:text-emerald-300">
                          CE OI (Chg)
                        </th>
                        <th className="py-2 px-2 text-right font-medium text-emerald-700 dark:text-emerald-300">
                          CE LTP
                        </th>
                        <th className="py-2 px-3 text-center font-bold text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800">
                          STRIKE &amp; ZONE
                        </th>
                        <th className="py-2 px-2 text-left font-medium text-rose-700 dark:text-rose-300">
                          PE LTP
                        </th>
                        <th className="py-2 px-2 text-right font-medium text-rose-700 dark:text-rose-300">
                          PE OI (Chg)
                        </th>
                        <th className="py-2 px-2 text-right font-medium text-rose-700 dark:text-rose-300">
                          PE Vol
                        </th>
                        <th className="py-2 px-2 text-right font-medium text-rose-700 dark:text-rose-300">
                          PE Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                      {strikeDetail.strikes.map((s) => (
                        <tr
                          key={s.strike}
                          className={
                            s.zoneBias === 'STRONG_SUPPLY'
                              ? 'bg-rose-500/10'
                              : s.zoneBias === 'STRONG_DEMAND'
                              ? 'bg-emerald-500/10'
                              : s.zoneBias === 'PIVOT'
                              ? 'bg-cyan-500/10'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="py-1.5 px-2 text-right">{fmtCr(s.callValueCr)}</td>
                          <td className="py-1.5 px-2 text-right text-slate-600 dark:text-slate-300">
                            {fmtInt(s.callVolume)}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <span>{fmtInt(s.callOI)}</span>{' '}
                            <span
                              className={`text-[10px] ${
                                s.callOIChange >= 0 ? 'text-rose-500' : 'text-emerald-500'
                              }`}
                            >
                              ({fmtInt(s.callOIChange, true)})
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right font-semibold text-slate-900 dark:text-white">
                            {s.callLtp.toFixed(2)}
                          </td>
                          <td className="py-1.5 px-3 text-center font-bold bg-slate-100/70 dark:bg-slate-800/60 whitespace-nowrap">
                            <span className="text-slate-900 dark:text-white">
                              {s.strike.toLocaleString('en-IN')}
                            </span>
                            {s.zoneBias !== 'NEUTRAL' && (
                              <span
                                className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-sans font-bold ${
                                  s.zoneBias.includes('SUPPLY')
                                    ? 'bg-rose-600 text-white'
                                    : s.zoneBias.includes('DEMAND')
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-cyan-600 text-white'
                                }`}
                              >
                                {s.zoneBias.replace('STRONG_', '')}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-left font-semibold text-slate-900 dark:text-white">
                            {s.putLtp.toFixed(2)}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <span>{fmtInt(s.putOI)}</span>{' '}
                            <span
                              className={`text-[10px] ${
                                s.putOIChange >= 0 ? 'text-emerald-500' : 'text-rose-500'
                              }`}
                            >
                              ({fmtInt(s.putOIChange, true)})
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right text-slate-600 dark:text-slate-300">
                            {fmtInt(s.putVolume)}
                          </td>
                          <td className="py-1.5 px-2 text-right">{fmtCr(s.putValueCr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: MCX COMMODITIES BUY/SELL VOLUME, TURNOVER & STRIKE SUPPLY/DEMAND */}
      {subTab === 'COMMODITIES_FLOW' && (
        <div className="space-y-4">
          {/* Commodity Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(deepSnapshot?.commodities ?? []).map((c) => {
              const active = activeCommodity?.symbol === c.symbol;
              const badge = buildupBadge(c.buildup);
              const totalQty = Math.max(1, c.totalBuyQty + c.totalSellQty);
              const buyPct = Math.round((c.totalBuyQty / totalQty) * 100);
              return (
                <button
                  key={c.symbol}
                  type="button"
                  onClick={() => setSelectedCommSym(c.symbol)}
                  className={`p-3 rounded-xl border text-left transition-all space-y-2 ${
                    active
                      ? 'bg-cyan-600/10 border-cyan-500 shadow-xs'
                      : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 hover:border-cyan-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {c.symbol} · {c.expiry}
                      </div>
                      <div className="text-[10px] text-slate-500">{c.name}</div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {fmtPrice(c.priceINR)}
                      </div>
                      <div
                        className={`text-[10px] font-semibold whitespace-nowrap ${
                          c.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatPointDiff(c.priceINR - c.prevCloseINR, c.priceINR, c.prevCloseINR)} (
                        {c.changePct >= 0 ? '+' : ''}
                        {c.changePct.toFixed(2)}%)
                      </div>
                    </div>
                  </div>

                  {/* Buy vs Sell Quantity Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Buy {fmtInt(c.totalBuyQty)}
                      </span>
                      <span className="text-rose-600 dark:text-rose-400">
                        Sell {fmtInt(c.totalSellQty)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-rose-500/75 overflow-hidden">
                      <div className="bg-emerald-500 h-full" style={{ width: `${buyPct}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1 text-[10px] font-mono pt-1 border-t border-slate-200/70 dark:border-slate-800">
                    <span className="text-slate-600 dark:text-slate-300">
                      Val {fmtCr(c.tradingValueCr)}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-sans font-semibold ${badge.cls}`}>
                      {badge.label.split(' ')[0]} {badge.label.split(' ')[1] || ''}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Focused MCX Commodity Supply / Demand & Strike Zone Map */}
          {activeCommodity && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeCommodity.name} ({activeCommodity.contractName}) — Supply &amp; Demand Strike Levels
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    ATP {fmtPrice(activeCommodity.avgPriceINR)} · Day Range{' '}
                    {fmtPrice(activeCommodity.lowPriceINR)} – {fmtPrice(activeCommodity.highPriceINR)} · Volume{' '}
                    {fmtInt(activeCommodity.volume)} · OI {fmtInt(activeCommodity.openInterest)} ({activeCommodity.oiChange >= 0 ? '+' : ''}
                    {fmtInt(activeCommodity.oiChange)}) · Trading Amount {fmtCr(activeCommodity.tradingValueCr)}
                  </div>
                  {activeCommodity.availableExpiries && activeCommodity.availableExpiries.length > 0 && (
                    <div className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400 mt-0.5">
                      Upcoming Expiries: {activeCommodity.availableExpiries.join(' · ')}
                    </div>
                  )}
                </div>

                {onPlotZonesOnChart && canPlotSymbolOnChart(activeCommodity.symbol) && (
                  <button
                    type="button"
                    onClick={() =>
                      onPlotZonesOnChart({
                        symbol: resolveChartSymbol(activeCommodity.symbol),
                        label: `${activeCommodity.symbol} MCX Institutional Futures Zone`,
                        spotPrice: activeCommodity.priceINR,
                        demandZone: {
                          low: activeCommodity.demandZone.low,
                          high: activeCommodity.demandZone.high,
                        },
                        supplyZone: {
                          low: activeCommodity.supplyZone.low,
                          high: activeCommodity.supplyZone.high,
                        },
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    Plot {activeCommodity.symbol} Zones on Chart
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                    MCX Demand Zone (Futures Low / ATP / Put Anchor)
                  </div>
                  <div className="text-base font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {fmtPrice(activeCommodity.demandZone.low)} – {fmtPrice(activeCommodity.demandZone.high)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Anchor Strike: {fmtPrice(activeCommodity.demandZone.anchorStrike)} · Buy/Sell Ratio{' '}
                    {activeCommodity.buySellRatio.toFixed(2)}x
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
                  <div className="font-semibold text-rose-700 dark:text-rose-300">
                    MCX Supply Zone (Futures High / Resistance Call Anchor)
                  </div>
                  <div className="text-base font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {fmtPrice(activeCommodity.supplyZone.low)} – {fmtPrice(activeCommodity.supplyZone.high)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Anchor Strike: {fmtPrice(activeCommodity.supplyZone.anchorStrike)} · Turnover{' '}
                    {fmtCr(activeCommodity.tradingValueCr)}
                  </div>
                </div>
              </div>

              {/* MCX Strike Step Ladder */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 font-mono tabular-nums text-xs">
                {activeCommodity.strikeLevels.map((lv) => (
                  <div
                    key={lv.strike}
                    className={`p-2 rounded-lg border text-center ${
                      lv.zoneRole.includes('SUPPLY')
                        ? 'bg-rose-500/10 border-rose-500/30'
                        : lv.zoneRole.includes('DEMAND')
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : lv.zoneRole === 'ATM_PIVOT'
                        ? 'bg-cyan-500/15 border-cyan-500/40'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-white">
                      {fmtPrice(lv.strike)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {lv.distancePct >= 0 ? '+' : ''}
                      {lv.distancePct.toFixed(2)}%
                    </div>
                    <div className="text-[9px] font-sans font-bold mt-0.5 text-slate-700 dark:text-slate-300">
                      {lv.zoneRole.replace('_', ' ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
