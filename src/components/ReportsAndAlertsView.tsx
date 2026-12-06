import React, { useEffect, useMemo, useState } from 'react';
import { formatCurrencyValue, formatNativePrice } from '../shared/quantEngine';
import type {
  AlertRule,
  AssetClass,
  CurrencyCode,
  ExecutionFill,
  MarketInstrument,
  TaxSummaryReport,
} from '../shared/types';

interface ReportsAndAlertsViewProps {
  instruments: MarketInstrument[];
  fills: ExecutionFill[];
  alerts: AlertRule[];
  currency: CurrencyCode;
  onCreateAlert: (payload: {
    symbol: string;
    condition: AlertRule['condition'];
    threshold: number;
    channel: AlertRule['channel'];
  }) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  onInspectFill?: (fill: ExecutionFill) => void;
}

export const ReportsAndAlertsView: React.FC<ReportsAndAlertsViewProps> = ({
  instruments,
  fills,
  alerts,
  currency,
  onCreateAlert,
  onDeleteAlert,
  onInspectFill,
}) => {
  const [search, setSearch] = useState('');
  const [assetFilter, setAssetFilter] = useState<'ALL' | AssetClass>('ALL');
  const [taxSummary, setTaxSummary] = useState<TaxSummaryReport | null>(null);

  const [alertSymbol, setAlertSymbol] = useState('MCXGOLD');
  const [alertCondition, setAlertCondition] = useState<AlertRule['condition']>('PRICE_ABOVE');
  const [alertThreshold, setAlertThreshold] = useState('124500');
  const [pushStatus, setPushStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    const loadTax = async () => {
      try {
        const res = await fetch(`/api/reports/tax?currency=${currency}`);
        if (!res.ok) return;
        const data = await res.json();
        setTaxSummary(data.summary as TaxSummaryReport);
      } catch {
        // ignore transient errors
      }
    };
    loadTax();
  }, [currency, fills.length]);

  const filteredFills = useMemo(() => {
    return fills.filter((f) => {
      if (assetFilter !== 'ALL' && f.assetClass !== assetFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          f.symbol.toLowerCase().includes(q) ||
          f.id.toLowerCase().includes(q) ||
          f.strategyName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [fills, assetFilter, search]);

  const requestPushPermission = async () => {
    if (typeof Notification === 'undefined') {
      setPushStatus('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setPushStatus(perm);
  };

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(alertThreshold);
    if (!Number.isFinite(num) || num <= 0) return;
    await onCreateAlert({
      symbol: alertSymbol,
      condition: alertCondition,
      threshold: num,
      channel: 'IN_APP_AND_PUSH',
    });
  };

  const downloadTaxJSON = () => {
    const payload = { summary: taxSummary, transactions: fills };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'meridian-quant-tax-statement-2026.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Tax & Performance Reporting Summary */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Year-End Tax & Performance Statement ({taxSummary?.fiscalYear || 'FY 2026-27'})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Automated Indian tax breakdown across NSE/BSE Equities (STCG/LTCG), F&amp;O Derivatives turnover, MCX Gold/Silver/Commodities, and brokerage deductions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/reports/tax?currency=${currency}&format=csv`}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              Export CSV Tax Ledger
            </a>
            <button
              type="button"
              onClick={downloadTaxJSON}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Print Statement
            </button>
          </div>
        </div>

        {taxSummary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-4">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">STCG (Equities/Idx)</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                {formatCurrencyValue(taxSummary.shortTermCapitalGainsUSD, currency)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">LTCG Estimate</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-1">
                {formatCurrencyValue(taxSummary.longTermCapitalGainsUSD, currency)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">F&O Net P&L</div>
              <div
                className={`text-sm font-mono tabular-nums font-semibold mt-1 ${
                  taxSummary.fnoDerivativesPnlUSD >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {taxSummary.fnoDerivativesPnlUSD >= 0 ? '+' : ''}
                {formatCurrencyValue(taxSummary.fnoDerivativesPnlUSD, currency)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Gold & Silver P&L</div>
              <div
                className={`text-sm font-mono tabular-nums font-semibold mt-1 ${
                  taxSummary.commoditiesMetalsPnlUSD >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {taxSummary.commoditiesMetalsPnlUSD >= 0 ? '+' : ''}
                {formatCurrencyValue(taxSummary.commoditiesMetalsPnlUSD, currency)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Brokerage & Fees</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400 mt-1">
                -{formatCurrencyValue(taxSummary.totalBrokerageAndFeesUSD, currency)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">Net Taxable P&L</div>
              <div className="text-sm font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400 mt-1">
                {formatCurrencyValue(taxSummary.estimatedTaxableNetUSD, currency)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Market Movement Alerts & Push Notifications */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Real-Time Price & Volatility Notification Rules
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Low-latency triggers monitored continuously on every streaming tick.
            </p>
          </div>
          <button
            type="button"
            onClick={requestPushPermission}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Push Alerts: {pushStatus === 'granted' ? 'Enabled' : pushStatus === 'denied' ? 'Blocked' : 'Enable Browser Push'}
          </button>
        </div>

        <form onSubmit={handleAddAlert} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3">
          <select
            value={alertSymbol}
            onChange={(e) => {
              const sym = e.target.value;
              setAlertSymbol(sym);
              const inst = instruments.find((i) => i.symbol === sym);
              if (inst) {
                const factor = alertCondition === 'PRICE_BELOW' ? 0.985 : 1.015;
                const decimals = inst.price < 10 ? 4 : 2;
                setAlertThreshold(
                  alertCondition === 'PCT_MOVE_ABOVE' ? '1.5' : (inst.price * factor).toFixed(decimals)
                );
              }
            }}
            className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          >
            {instruments.map((i) => (
              <option key={i.symbol} value={i.symbol}>
                {i.symbol} — {i.price}
              </option>
            ))}
          </select>
          <select
            value={alertCondition}
            onChange={(e) => setAlertCondition(e.target.value as AlertRule['condition'])}
            className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          >
            <option value="PRICE_ABOVE">Price Crosses Above</option>
            <option value="PRICE_BELOW">Price Drops Below</option>
            <option value="PCT_MOVE_ABOVE">Intraday Move % Above</option>
          </select>
          <input
            type="number"
            step="0.01"
            value={alertThreshold}
            onChange={(e) => setAlertThreshold(e.target.value)}
            placeholder="Threshold"
            className="px-3 py-2 text-xs font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            Add Alert Rule
          </button>
        </form>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
          {alerts.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">No active price alerts configured.</div>
          ) : (
            alerts.map((al) => (
              <div key={al.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {al.symbol}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {al.condition.replace(/_/g, ' ')}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                    {al.condition === 'PCT_MOVE_ABOVE' ? `${al.threshold}%` : al.threshold}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span
                    className={
                      al.active
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : 'text-amber-600 dark:text-amber-400 font-medium'
                    }
                  >
                    {al.active ? 'Armed' : `Triggered ${al.triggeredAt ? new Date(al.triggeredAt).toLocaleTimeString() : ''}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteAlert(al.id)}
                  className="text-rose-600 dark:text-rose-400 hover:underline font-medium"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Full Execution Audit Log */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Execution & Transaction Audit Log ({filteredFills.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter symbol, order ID, strategy..."
              className="h-8 px-3 py-0 text-xs leading-normal rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
            <select
              value={assetFilter}
              onChange={(e) => setAssetFilter(e.target.value as 'ALL' | AssetClass)}
              className="h-8 px-2.5 py-0 text-xs leading-normal rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All Asset Classes</option>
              <option value="INDICES">Indices</option>
              <option value="STOCKS">Stocks</option>
              <option value="COMMODITIES">Commodities</option>
              <option value="CURRENCY">Currency Derivatives</option>
              <option value="FNO">F&O Derivatives</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-left font-medium">Order ID</th>
                <th className="py-2.5 px-3 text-left font-medium">Timestamp</th>
                <th className="py-2.5 px-3 text-left font-medium">Symbol</th>
                <th className="py-2.5 px-3 text-left font-medium">Class</th>
                <th className="py-2.5 px-3 text-left font-medium">Side / Type</th>
                <th className="py-2.5 px-3 text-right font-medium">Qty</th>
                <th className="py-2.5 px-3 text-right font-medium">Fill Price</th>
                <th className="py-2.5 px-3 text-right font-medium">Fees</th>
                <th className="py-2.5 px-3 text-right font-medium">Realized P&L</th>
                <th className="py-2.5 px-3 text-left font-medium">Strategy</th>
                <th className="py-2.5 px-3 text-right font-medium">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {filteredFills.map((f) => (
                <tr
                  key={f.id}
                  onClick={() => onInspectFill?.(f)}
                  title={onInspectFill ? 'Click to open chart with trade entry/exit & zones' : undefined}
                  className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                    onInspectFill ? 'cursor-pointer' : ''
                  }`}
                >
                  <td className="py-2 px-3 text-slate-500">{f.id}</td>
                  <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {new Date(f.timestamp).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: true,
                    })}
                  </td>
                  <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                    {f.symbol}
                  </td>
                  <td className="py-2 px-3 text-slate-500 font-sans">{f.assetClass}</td>
                  <td
                    className={`py-2 px-3 font-semibold ${
                      f.side === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {f.side} · {f.orderType}
                  </td>
                  <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                    {f.quantity}
                  </td>
                  <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100">
                    {formatNativePrice(f.fillPrice, f.nativeCurrency)}
                  </td>
                  <td className="py-2 px-3 text-right text-slate-500">
                    {formatCurrencyValue(f.feesUSD, currency)}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-semibold ${
                      f.realizedPnlUSD >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {f.realizedPnlUSD >= 0 ? '+' : ''}
                    {formatCurrencyValue(f.realizedPnlUSD, currency)}
                  </td>
                  <td className="py-2 px-3 text-slate-600 dark:text-slate-300 font-sans truncate max-w-[160px]">
                    {f.strategyName}
                  </td>
                  <td className="py-2 px-3 text-right text-slate-500">{f.latencyMs}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
