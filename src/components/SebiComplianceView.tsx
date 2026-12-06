import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CandlestickChart as CandleIcon,
  CheckCircle2,
  Clock,
  Scale,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatNativePrice, formatPointDiff, getFuturesSymbol } from '../shared/quantEngine';
import {
  evaluateSebiOrderCompliance,
  MAIN_BENCHMARK_INDICES_META,
  SEBI_RULES_CATALOG,
  type SebiRuleCategory,
  type SebiRulePhase,
} from '../shared/sebiRules';
import type { MarketInstrument } from '../shared/types';

interface SebiComplianceViewProps {
  instruments: MarketInstrument[];
  onOpenInstrumentChart: (symbol: string, fullScreen?: boolean) => void;
  onOpenOptionChain: (symbol: string) => void;
}

export const SebiComplianceView: React.FC<SebiComplianceViewProps> = ({
  instruments,
  onOpenInstrumentChart,
  onOpenOptionChain,
}) => {
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | SebiRulePhase>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SebiRuleCategory>('ALL');

  // Interactive SEBI Pre-Trade Compliance Simulator
  const [simSymbol, setSimSymbol] = useState<string>('NIFTY50');
  const [simOrderMode, setSimOrderMode] = useState<'DIRECT_SPOT' | 'FUTURES' | 'OPTION_CE'>('DIRECT_SPOT');
  const [simLots, setSimLots] = useState<string>('1');

  const activeCount = useMemo(
    () => SEBI_RULES_CATALOG.filter((r) => r.phase === 'ACTIVE').length,
    []
  );
  const upcomingCount = useMemo(
    () => SEBI_RULES_CATALOG.filter((r) => r.phase === 'UPCOMING').length,
    []
  );

  const filteredRules = useMemo(() => {
    return SEBI_RULES_CATALOG.filter((rule) => {
      if (phaseFilter !== 'ALL' && rule.phase !== phaseFilter) return false;
      if (categoryFilter !== 'ALL' && rule.category !== categoryFilter) return false;
      return true;
    });
  }, [phaseFilter, categoryFilter]);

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
    });

    return {
      targetInst,
      qty,
      estPrice,
      result,
    };
  }, [instruments, simSymbol, simOrderMode, simLots]);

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
            Retail Algo &amp; Brokerage Policy
          </div>
          <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
            10 OPS · ₹20/Order
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Static IP, Algo ID Tagging, Flat ₹20 Buy &amp; Sell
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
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
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Lots Multiplier</label>
            <input
              type="number"
              min={1}
              max={100}
              value={simLots}
              onChange={(e) => setSimLots(e.target.value)}
              className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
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
                  ? `COMPLIANT · Order Permitted on ${simCheck.targetInst.symbol}`
                  : `BLOCKED BY SEBI RULE · ${simCheck.targetInst.symbol} Direct Spot Prohibited`}
              </span>
            </div>
            <span className="font-mono">
              Qty {simCheck.qty} · Notional ₹
              {Math.round(simCheck.result.notionalINR).toLocaleString('en-IN')} · Brokerage ₹20
            </span>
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
            • Expiry Policy: {simCheck.result.expiryRuleSummary}
          </div>
        </div>
      </div>

      {/* Filterable SEBI Active + Upcoming Rules Matrix */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              SEBI Regulations &amp; Upcoming Future Rules ({filteredRules.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enforced market structure circulars plus upcoming 2025–2027 SEBI Derivatives, Algo &amp; Settlement mandates.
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
                rule.phase === 'ACTIVE'
                  ? 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                  : 'bg-amber-500/5 border-amber-500/30'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {rule.code}
                </span>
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

              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {rule.title}
              </div>

              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {rule.authority} · {rule.effectiveWindow}
              </div>

              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{rule.summary}</p>

              <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800/80 space-y-1 text-[11px]">
                <div className="text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">Trader Impact:</strong>{' '}
                  {rule.impactOnTraders}
                </div>
                <div className="text-blue-700 dark:text-blue-300">
                  <strong>Terminal Control:</strong> {rule.terminalGuardNote}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
