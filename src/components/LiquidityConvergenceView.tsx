import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CandlestickChart,
  Eye,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  LiquiditySectorNode,
  LiquidityStreamSnapshot,
  LiquidityTradePick,
} from '../shared/types';

interface LiquidityConvergenceViewProps {
  onInspectOrderBlock: (pick: LiquidityTradePick) => Promise<void> | void;
  onSelectSymbolOnly?: (symbol: string) => void;
}

type ViewSubMode = 'SANKEY' | 'BLOCK_DEALS';
type PickFilterTab = 'TOP' | 'BULLISH' | 'BEARISH';
type SegmentScope = 'ALL' | 'STOCKS' | 'FNO_INDICES' | 'COMMODITIES_FX' | 'ALGO';

function formatInrPrice(val: number): string {
  if (!Number.isFinite(val)) return '₹0.00';
  const decimals = Math.abs(val) > 0 && Math.abs(val) < 10 ? 4 : 2;
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatZoneNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val) < 10) return val.toFixed(3);
  return Math.round(val).toLocaleString('en-IN');
}

function buildSparklinePoints(series: number[], w = 240, h = 44): {
  pathD: string;
  zoneRect: { x: number; y: number; width: number; height: number };
} {
  const pts = series.length >= 2 ? series : [100, 101];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(max - min, min * 0.002, 0.01);
  const padY = 6;
  const innerH = h - padY * 2;
  const coords = pts.map((v, i) => {
    const x = (i / (pts.length - 1)) * w;
    const y = padY + (1 - (v - min) / span) * innerH;
    return { x, y };
  });
  const pathD = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  return {
    pathD,
    zoneRect: {
      x: w * 0.22,
      y: h * 0.48,
      width: w * 0.34,
      height: h * 0.34,
    },
  };
}

export const LiquidityConvergenceView: React.FC<LiquidityConvergenceViewProps> = ({
  onInspectOrderBlock,
}) => {
  const [snapshot, setSnapshot] = useState<LiquidityStreamSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subMode, setSubMode] = useState<ViewSubMode>('SANKEY');
  const [pickTab, setPickTab] = useState<PickFilterTab>('TOP');
  const [segmentScope, setSegmentScope] = useState<SegmentScope>('ALL');
  const [selectedSector, setSelectedSector] = useState<string | null>(null);
  const [hoveredSector, setHoveredSector] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [countdownSec, setCountdownSec] = useState<number>(30);
  const [inspectingSymbol, setInspectingSymbol] = useState<string | null>(null);

  const loadSnapshot = async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    try {
      const res = await fetch(
        `/api/market/liquidity-stream${forceRefresh ? '?refresh=1' : ''}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as LiquidityStreamSnapshot;
      setSnapshot(data);
      setError(null);
      setCountdownSec(30);
      setSelectedSymbol((prev) => {
        if (prev && data.picks.some((p) => p.symbol === prev)) return prev;
        return data.picks[0]?.symbol || '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync liquidity stream');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadSnapshot(false);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          void loadSnapshot(true);
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const scopedPicks = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.picks.filter((p) => {
      if (segmentScope === 'STOCKS' && p.segmentTag !== 'STOCKS' && p.segmentTag !== 'ALGO') {
        return false;
      }
      if (
        segmentScope === 'FNO_INDICES' &&
        p.segmentTag !== 'INDICES' &&
        p.segmentTag !== 'FNO'
      ) {
        return false;
      }
      if (
        segmentScope === 'COMMODITIES_FX' &&
        p.segmentTag !== 'COMMODITIES' &&
        p.segmentTag !== 'CURRENCY'
      ) {
        return false;
      }
      if (segmentScope === 'ALGO' && !p.hasLiveAlgoTrade) {
        return false;
      }
      if (selectedSector && p.sector !== selectedSector) {
        return false;
      }
      if (q) {
        const hay = `${p.symbol} ${p.name} ${p.sector} ${p.segmentTag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, segmentScope, selectedSector, searchQuery]);

  const tabCounts = useMemo(() => {
    const bull = scopedPicks.filter((p) => p.direction === 'BULLISH');
    const bear = scopedPicks.filter((p) => p.direction === 'BEARISH');
    return {
      top: scopedPicks.length,
      bullish: bull.length,
      bearish: bear.length,
      bullList: bull,
      bearList: bear,
    };
  }, [scopedPicks]);

  const displayedPicks = useMemo(() => {
    const list =
      pickTab === 'BULLISH'
        ? tabCounts.bullList
        : pickTab === 'BEARISH'
        ? tabCounts.bearList
        : scopedPicks;
    return list.slice(0, 60);
  }, [pickTab, scopedPicks, tabCounts]);

  const filteredSectors = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snapshot.sectors;
    return snapshot.sectors.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.topSymbol && s.topSymbol.toLowerCase().includes(q))
    );
  }, [snapshot, searchQuery]);

  const filteredBlockDeals = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snapshot.blockDeals;
    return snapshot.blockDeals.filter((d) =>
      `${d.symbol} ${d.companyName} ${d.clientName} ${d.participantClass}`
        .toLowerCase()
        .includes(q)
    );
  }, [snapshot, searchQuery]);

  const selectedPick = useMemo(() => {
    if (!snapshot) return null;
    return (
      snapshot.picks.find((p) => p.symbol === selectedSymbol) ||
      displayedPicks[0] ||
      snapshot.picks[0] ||
      null
    );
  }, [snapshot, selectedSymbol, displayedPicks]);

  // Sankey layout calculation (top 12 sectors by turnover)
  const sankeyModel = useMemo(() => {
    const sectorsSlice = filteredSectors.slice(0, 12);
    const inflows = sectorsSlice.filter((s) => s.flowDirection === 'INFLOW');
    const outflows = sectorsSlice.filter((s) => s.flowDirection === 'OUTFLOW');
    const ordered: LiquiditySectorNode[] = [...inflows, ...outflows];
    const svgH = 440;
    const svgW = 460;
    const leftX = 4;
    const rightBoxX = 278;
    const bullTargetY = 128;
    const bearTargetY = 365;
    const rowStep = ordered.length > 1 ? 355 / Math.max(ordered.length - 1, 1) : 0;
    const maxTurnover = Math.max(1, ...ordered.map((s) => s.turnoverCr));

    const ribbons = ordered.map((sec, idx) => {
      const y1 = 42 + idx * rowStep;
      const isBull = sec.flowDirection === 'INFLOW';
      const targetGroup = isBull ? inflows : outflows;
      const idxInGroup = Math.max(0, targetGroup.findIndex((x) => x.id === sec.id));
      const groupSpread = Math.min(72, Math.max(16, targetGroup.length * 8));
      const y2Base = isBull ? bullTargetY : bearTargetY;
      const y2Offset =
        targetGroup.length > 1
          ? (idxInGroup / (targetGroup.length - 1) - 0.5) * groupSpread
          : 0;
      const y2 = y2Base + y2Offset;

      const strokeW = Math.max(3.5, Math.min(18, (sec.turnoverCr / maxTurnover) * 16 + 3));
      const cx1 = leftX + 125;
      const cx2 = rightBoxX - 90;
      const d = `M ${leftX} ${y1.toFixed(1)} C ${cx1} ${y1.toFixed(1)}, ${cx2} ${y2.toFixed(
        1
      )}, ${rightBoxX} ${y2.toFixed(1)}`;
      return {
        sector: sec,
        d,
        y1,
        y2,
        strokeW,
        isBull,
      };
    });

    const hoveredNode = hoveredSector
      ? ordered.find((s) => s.id === hoveredSector) || null
      : null;

    return { svgW, svgH, ribbons, hoveredNode };
  }, [filteredSectors, hoveredSector]);

  const handleInspectClick = async (pick: LiquidityTradePick) => {
    setInspectingSymbol(pick.symbol);
    try {
      await onInspectOrderBlock(pick);
    } finally {
      setInspectingSymbol(null);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="bg-white dark:bg-[#080F1D] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="h-10 bg-slate-100 dark:bg-slate-900 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-3 h-[540px] bg-slate-100 dark:bg-slate-900 rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-[540px] bg-slate-100 dark:bg-slate-900 rounded-xl animate-pulse" />
          <div className="lg:col-span-4 h-[540px] bg-slate-100 dark:bg-slate-900 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="bg-white dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
        <p className="text-sm text-rose-600 dark:text-rose-400 font-medium">
          {error || 'Unable to load Live Liquidity Stream Convergence.'}
        </p>
        <button
          type="button"
          onClick={() => void loadSnapshot(true)}
          className="mt-3 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
        >
          Retry Live Sync
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800/90 rounded-2xl p-3.5 sm:p-4 space-y-3.5 shadow-sm dark:shadow-xl">
      {/* Top Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSubMode('SANKEY')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 border ${
              subMode === 'SANKEY'
                ? 'bg-emerald-50 dark:bg-emerald-600/20 border-emerald-500/70 dark:border-emerald-500/60 text-emerald-800 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Sector Liquidity Stream &amp; Sankey</span>
          </button>

          <button
            type="button"
            onClick={() => setSubMode('BLOCK_DEALS')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 border ${
              subMode === 'BLOCK_DEALS'
                ? 'bg-amber-50 dark:bg-amber-500/20 border-amber-500 dark:border-amber-500/60 text-amber-900 dark:text-amber-200'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-amber-400 dark:hover:border-amber-500/40'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Institutional Block Deals ({snapshot.blockDeals.length})</span>
            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-500/40 font-mono tabular-nums text-[11px] text-amber-800 dark:text-amber-300">
              ₹{snapshot.blockDealsTotalCr.toFixed(1)} Cr
            </span>
          </button>
        </div>

        {/* Segment Scope Filter + Search */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px]">
            {(
              [
                ['ALL', 'All Trades'],
                ['STOCKS', 'NSE Stocks'],
                ['FNO_INDICES', 'Indices & F&O'],
                ['COMMODITIES_FX', 'MCX & FX'],
                ['ALGO', 'Algo Trades'],
              ] as [SegmentScope, string][]
            ).map(([scopeId, label]) => (
              <button
                key={scopeId}
                type="button"
                onClick={() => setSegmentScope(scopeId)}
                className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  segmentScope === scopeId
                    ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search symbol, sector or FII/DII..."
              className="w-56 sm:w-64 pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 dark:focus:border-emerald-500/60"
            />
          </div>
        </div>
      </div>

      {subMode === 'BLOCK_DEALS' ? (
        <div className="bg-slate-50/70 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                NSE &amp; BSE Institutional Bulk / Block Deals ({filteredBlockDeals.length})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Total Traded Value: ₹{snapshot.blockDealsTotalCr.toLocaleString('en-IN')} Cr · Click any symbol to inspect its live Order Block &amp; chart
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSubMode('SANKEY')}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600/20 border border-emerald-600 dark:border-emerald-500/50 text-white dark:text-emerald-300 dark:hover:bg-emerald-600/30"
            >
              Back to Sankey Convergence
            </button>
          </div>
          <div className="overflow-x-auto max-h-[540px] bg-white dark:bg-transparent">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 text-left font-medium">Date</th>
                  <th className="py-2.5 px-3 text-left font-medium">Symbol</th>
                  <th className="py-2.5 px-3 text-left font-medium">Client / Institution</th>
                  <th className="py-2.5 px-3 text-left font-medium">Class</th>
                  <th className="py-2.5 px-3 text-left font-medium">Side</th>
                  <th className="py-2.5 px-3 text-right font-medium">Quantity</th>
                  <th className="py-2.5 px-3 text-right font-medium">Price</th>
                  <th className="py-2.5 px-3 text-right font-medium">Value (₹ Cr)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono tabular-nums">
                {filteredBlockDeals.slice(0, 100).map((d) => {
                  const matchedPick = snapshot.picks.find((p) => p.symbol === d.symbol);
                  return (
                    <tr
                      key={d.id}
                      onClick={() => {
                        if (matchedPick) {
                          setSelectedSymbol(matchedPick.symbol);
                          void handleInspectClick(matchedPick);
                        }
                      }}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/80 transition-colors cursor-pointer"
                    >
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {d.date}
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {d.symbol}
                            </div>
                            <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                              {d.companyName}
                            </div>
                          </div>
                          {matchedPick && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSymbol(matchedPick.symbol);
                                void handleInspectClick(matchedPick);
                              }}
                              title={`Open direct chart for ${d.symbol}`}
                              aria-label={`Open direct chart for ${d.symbol}`}
                              className="w-6 h-6 rounded-md bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white border border-blue-200 dark:border-blue-500/35 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                            >
                              <CandlestickChart className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 font-sans text-slate-700 dark:text-slate-200 max-w-[260px] truncate">
                        {d.clientName}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`text-[10px] font-bold ${
                            d.participantClass === 'FII'
                              ? 'text-cyan-700 dark:text-cyan-400'
                              : d.participantClass === 'DII'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {d.participantClass}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`font-bold ${
                            d.side === 'BUY'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {d.side}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right text-slate-800 dark:text-slate-200">
                        {d.quantity.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-800 dark:text-slate-200">
                        {formatInrPrice(d.priceINR)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-amber-700 dark:text-amber-300">
                        ₹{d.valueCr.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
                {filteredBlockDeals.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No matching block/bulk deals for "{searchQuery}".
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* 3-COLUMN SECTOR LIQUIDITY + SANKEY CONVERGENCE + ORDER BLOCK PICKS */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
          {/* LEFT COLUMN: NSE SECTOR LIQUIDITY */}
          <div className="xl:col-span-3 bg-slate-50/80 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800/90 rounded-xl p-3 flex flex-col">
            <div className="flex items-center justify-between gap-2 px-1 pb-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-800 dark:text-slate-200 uppercase">
                <Activity className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                <span>NSE Sector Liquidity</span>
              </div>
              {selectedSector && (
                <button
                  type="button"
                  onClick={() => setSelectedSector(null)}
                  className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Clear ({selectedSector})
                </button>
              )}
            </div>

            <div className="space-y-2 overflow-y-auto max-h-[590px] pr-1">
              {filteredSectors.map((sec) => {
                const isInflow = sec.flowDirection === 'INFLOW';
                const isSelected = selectedSector === sec.id;
                const isHovered = hoveredSector === sec.id;

                return (
                  <button
                    key={sec.id}
                    type="button"
                    onMouseEnter={() => setHoveredSector(sec.id)}
                    onMouseLeave={() => setHoveredSector(null)}
                    onClick={() =>
                      setSelectedSector((curr) => (curr === sec.id ? null : sec.id))
                    }
                    className={`w-full text-left rounded-lg border p-2.5 transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? isInflow
                          ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-500 dark:border-emerald-500/70'
                          : 'bg-rose-50 dark:bg-rose-950/35 border-rose-500 dark:border-rose-500/70'
                        : isHovered
                        ? 'bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                        : 'bg-white dark:bg-[#0E1729] border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-1 h-7 rounded-full shrink-0 ${
                          isInflow ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {sec.name}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          ₹{sec.turnoverCr.toLocaleString('en-IN')} Cr · A:{sec.advances} D:
                          {sec.declines}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div
                        className={`text-xs font-bold ${
                          sec.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {sec.changePct >= 0 ? '+' : ''}
                        {sec.changePct.toFixed(2)}%
                      </div>
                      <div
                        className={`text-[10px] font-semibold tracking-wider mt-0.5 ${
                          isInflow
                            ? 'text-emerald-700/85 dark:text-emerald-500/80'
                            : 'text-rose-700/85 dark:text-rose-500/80'
                        }`}
                      >
                        {sec.flowDirection}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* CENTER COLUMN: LIQUIDITY STREAM CONVERGENCE (SANKEY SVG + POOLS) */}
          <div className="xl:col-span-5 bg-slate-50/80 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800/90 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-800 dark:text-slate-200 uppercase">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Liquidity Stream Convergence</span>
              </div>
              <div className="text-xs font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                {snapshot.buyingInflowPct.toFixed(1)}% BUYING INFLOW
              </div>
            </div>

            {/* Interactive SVG Sankey Convergence Canvas */}
            <div className="relative flex-1 bg-white dark:bg-[#070C17] border border-slate-200 dark:border-slate-800/80 rounded-xl p-2 min-h-[455px] flex items-center justify-center overflow-hidden">
              <svg
                viewBox={`0 0 ${sankeyModel.svgW} ${sankeyModel.svgH}`}
                className="w-full h-full max-h-[480px]"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="bullFlowGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#059669" stopOpacity="0.48" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0.82" />
                  </linearGradient>
                  <linearGradient id="bearFlowGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#BE123C" stopOpacity="0.48" />
                    <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.82" />
                  </linearGradient>
                </defs>

                {/* Faint left terminal guide */}
                <line
                  x1="4"
                  y1="26"
                  x2="4"
                  y2="412"
                  className="stroke-slate-300 dark:stroke-slate-800"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />

                {/* Flow Ribbons */}
                {sankeyModel.ribbons.map((rib) => {
                  const active =
                    hoveredSector === rib.sector.id || selectedSector === rib.sector.id;
                  const dimmed =
                    (hoveredSector || selectedSector) &&
                    hoveredSector !== rib.sector.id &&
                    selectedSector !== rib.sector.id;

                  return (
                    <g
                      key={rib.sector.id}
                      onMouseEnter={() => setHoveredSector(rib.sector.id)}
                      onMouseLeave={() => setHoveredSector(null)}
                      onClick={() =>
                        setSelectedSector((curr) =>
                          curr === rib.sector.id ? null : rib.sector.id
                        )
                      }
                      className="cursor-pointer"
                    >
                      <path
                        d={rib.d}
                        fill="none"
                        stroke={rib.isBull ? 'url(#bullFlowGrad)' : 'url(#bearFlowGrad)'}
                        strokeWidth={active ? rib.strokeW + 2.5 : rib.strokeW}
                        strokeOpacity={active ? 0.96 : dimmed ? 0.25 : 0.72}
                        strokeLinecap="round"
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Hover Sector Readout Pill inside Sankey */}
              {sankeyModel.hoveredNode && (
                <div className="absolute top-3 left-3 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono tabular-nums pointer-events-none shadow-md dark:shadow-lg">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {sankeyModel.hoveredNode.name}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    ₹{sankeyModel.hoveredNode.turnoverCr.toLocaleString('en-IN')} Cr ·{' '}
                    <span
                      className={
                        sankeyModel.hoveredNode.changePct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {sankeyModel.hoveredNode.changePct >= 0 ? '+' : ''}
                      {sankeyModel.hoveredNode.changePct.toFixed(2)}%
                    </span>
                  </div>
                </div>
              )}

              {/* Overlay Pool Cards positioned cleanly on right half of Sankey canvas */}
              <div className="absolute right-3 top-4 bottom-4 w-[166px] sm:w-[178px] flex flex-col justify-between pointer-events-auto gap-3">
                {/* BULLISH POOL CARD */}
                <div className="bg-emerald-50/95 dark:bg-[#06241B]/95 border border-emerald-500/70 rounded-xl p-2.5 shadow-md dark:shadow-lg">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tracking-wide">
                      BULLISH POOL
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickTab('BULLISH')}
                      className="text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                    >
                      View
                    </button>
                  </div>
                  <div className="text-xs font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                    {snapshot.bullishPool.count} TRADES
                  </div>
                  <div className="text-[10px] font-mono text-emerald-700/80 dark:text-emerald-400/80 mb-1.5">
                    {snapshot.bullishPool.buildupLabel}
                  </div>
                  <div className="border-t border-emerald-500/25 pt-1.5 space-y-1">
                    {snapshot.bullishPool.topSymbols.map((item, idx) => {
                      const poolPick = snapshot.picks.find((p) => p.symbol === item.symbol);
                      return (
                        <div
                          key={item.symbol}
                          className={`w-full flex items-center justify-between gap-1 text-[11px] font-mono px-1 py-0.5 rounded transition-colors ${
                            selectedPick?.symbol === item.symbol
                              ? 'bg-emerald-500/20 text-emerald-950 dark:text-white font-bold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedSymbol(item.symbol)}
                            className="flex-1 min-w-0 flex items-center justify-between text-left"
                          >
                            <span className="truncate">
                              {idx + 1}. {item.symbol}
                            </span>
                            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 shrink-0 font-semibold ml-1">
                              {item.score}
                            </span>
                          </button>
                          {poolPick && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSymbol(item.symbol);
                                void handleInspectClick(poolPick);
                              }}
                              title={`Open direct chart for ${item.symbol}`}
                              aria-label={`Open direct chart for ${item.symbol}`}
                              className="p-0.5 rounded text-blue-600 dark:text-blue-400 hover:bg-blue-600 hover:text-white shrink-0 transition-colors cursor-pointer"
                            >
                              <CandlestickChart className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {snapshot.bullishPool.count > 5 && (
                    <div className="text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                      +{snapshot.bullishPool.count - 5} others
                    </div>
                  )}
                </div>

                {/* BEARISH POOL CARD */}
                <div className="bg-rose-50/95 dark:bg-[#270A13]/95 border border-rose-500/70 rounded-xl p-2.5 shadow-md dark:shadow-lg">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-400 tracking-wide">
                      BEARISH POOL
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickTab('BEARISH')}
                      className="text-[10px] font-mono font-semibold text-rose-700 dark:text-rose-300 hover:underline"
                    >
                      View
                    </button>
                  </div>
                  <div className="text-xs font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                    {snapshot.bearishPool.count} TRADES
                  </div>
                  <div className="text-[10px] font-mono text-rose-700/80 dark:text-rose-400/80 mb-1.5">
                    {snapshot.bearishPool.buildupLabel}
                  </div>
                  <div className="border-t border-rose-500/25 pt-1.5 space-y-1">
                    {snapshot.bearishPool.topSymbols.slice(0, 3).map((item, idx) => {
                      const poolPick = snapshot.picks.find((p) => p.symbol === item.symbol);
                      return (
                        <div
                          key={item.symbol}
                          className={`w-full flex items-center justify-between gap-1 text-[11px] font-mono px-1 py-0.5 rounded transition-colors ${
                            selectedPick?.symbol === item.symbol
                              ? 'bg-rose-500/20 text-rose-950 dark:text-white font-bold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-rose-500/15'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedSymbol(item.symbol)}
                            className="flex-1 min-w-0 flex items-center justify-between text-left"
                          >
                            <span className="truncate">
                              {idx + 1}. {item.symbol}
                            </span>
                            <span className="text-[10px] text-rose-700 dark:text-rose-400 shrink-0 font-semibold ml-1">
                              {item.score}
                            </span>
                          </button>
                          {poolPick && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSymbol(item.symbol);
                                void handleInspectClick(poolPick);
                              }}
                              title={`Open direct chart for ${item.symbol}`}
                              aria-label={`Open direct chart for ${item.symbol}`}
                              className="p-0.5 rounded text-blue-600 dark:text-blue-400 hover:bg-blue-600 hover:text-white shrink-0 transition-colors cursor-pointer"
                            >
                              <CandlestickChart className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {snapshot.bearishPool.count > 3 && (
                    <div className="text-[10px] font-mono font-semibold text-rose-700 dark:text-rose-400 mt-1">
                      +{snapshot.bearishPool.count - 3} others
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Selected & Inspect Order Block Bar */}
            <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
              {selectedPick ? (
                <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  Selected:{' '}
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selectedPick.symbol}
                  </span>{' '}
                  <span className="text-slate-500 dark:text-slate-400">
                    ({formatInrPrice(selectedPick.price)})
                  </span>
                  {selectedPick.hasLiveAlgoTrade && (
                    <span className="ml-2 text-[10px] text-cyan-700 dark:text-cyan-400 font-semibold">
                      · ALGO {selectedPick.algoTradeSide}
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-500">Select any trade</div>
              )}

              {selectedPick && (
                <button
                  type="button"
                  disabled={inspectingSymbol === selectedPick.symbol}
                  onClick={() => void handleInspectClick(selectedPick)}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {inspectingSymbol === selectedPick.symbol
                      ? 'Loading Chart...'
                      : 'Inspect Order Block'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: TOP PICKS / BULLISH / BEARISH + ORDER BLOCK CARDS */}
          <div className="xl:col-span-4 bg-slate-50/80 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800/90 rounded-xl p-3 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800/80">
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPickTab('TOP')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    pickTab === 'TOP'
                      ? 'bg-slate-900 dark:bg-slate-800 text-white border border-slate-900 dark:border-slate-700'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Top Picks ({tabCounts.top})
                </button>
                <button
                  type="button"
                  onClick={() => setPickTab('BULLISH')}
                  className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
                    pickTab === 'BULLISH'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-500/60 dark:border-emerald-500/50'
                      : 'text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300'
                  }`}
                >
                  <TrendingUp className="w-3 h-3" />
                  <span>Bullish ({tabCounts.bullish})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPickTab('BEARISH')}
                  className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
                    pickTab === 'BEARISH'
                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-500/60 dark:border-rose-500/50'
                      : 'text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300'
                  }`}
                >
                  <TrendingDown className="w-3 h-3" />
                  <span>Bearish ({tabCounts.bearish})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void loadSnapshot(true)}
                className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                title="Sync live orderbook liquidity immediately"
              >
                <RefreshCw
                  className={`w-3 h-3 ${refreshing ? 'animate-spin text-emerald-600 dark:text-emerald-400' : ''}`}
                />
                <span>Auto-Sync: {countdownSec}s</span>
              </button>
            </div>

            <div className="mt-2.5 space-y-2.5 overflow-y-auto max-h-[580px] pr-1">
              {displayedPicks.map((pick) => {
                const isBull = pick.direction === 'BULLISH';
                const isSelected = selectedPick?.symbol === pick.symbol;
                const { pathD, zoneRect } = buildSparklinePoints(pick.sparkline);

                return (
                  <div
                    key={pick.symbol}
                    onClick={() => setSelectedSymbol(pick.symbol)}
                    className={`rounded-xl border p-3 transition-colors cursor-pointer ${
                      isSelected
                        ? isBull
                          ? 'bg-emerald-50/60 dark:bg-[#0C1D1A] border-emerald-500 dark:border-emerald-500/80'
                          : 'bg-rose-50/60 dark:bg-[#1D0D15] border-rose-500 dark:border-rose-500/80'
                        : 'bg-white dark:bg-[#0E1729] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {/* Header Row */}
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {pick.symbol}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                          {pick.sector}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                          #{pick.rank}/{pick.totalUniverse}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                            isBull
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-500/35'
                              : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-300 dark:border-rose-500/35'
                          }`}
                        >
                          {isBull ? (
                            <TrendingUp className="w-3 h-3" />
                          ) : (
                            <TrendingDown className="w-3 h-3" />
                          )}
                          <span>{pick.direction}</span>
                        </span>
                        <span className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-[11px] font-bold font-mono text-slate-900 dark:text-white">
                          {pick.score}
                        </span>
                        <button
                          type="button"
                          disabled={inspectingSymbol === pick.symbol}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSymbol(pick.symbol);
                            void handleInspectClick(pick);
                          }}
                          title={`Open direct chart for ${pick.symbol}`}
                          aria-label={`Open direct chart for ${pick.symbol}`}
                          className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white border border-blue-200 dark:border-blue-500/35 flex items-center justify-center transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {inspectingSymbol === pick.symbol ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CandlestickChart className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Price + Change + VWAP */}
                    <div className="mt-2 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="text-lg font-bold text-slate-900 dark:text-white">
                          {formatInrPrice(pick.price)}
                        </span>
                        <span
                          className={`text-xs font-semibold truncate ${
                            pick.changePct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {pick.changePct >= 0 ? '↗ +' : '↘ '}
                          {pick.changePct.toFixed(2)}% ({formatInrPrice(Math.abs(pick.change))})
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          pick.vwapQty >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {pick.vwapDeltaText}
                      </span>
                    </div>

                    {/* Mini Order Block Sparkline Box */}
                    <div className="mt-2.5 bg-slate-50 dark:bg-[#070C17] border border-slate-200 dark:border-slate-800/80 rounded-lg px-2.5 py-2">
                      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums mb-0.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          OB: {formatInrPrice(pick.obPrice)}
                        </span>
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          R:R {pick.riskReward}
                        </span>
                      </div>
                      <div className="relative h-11">
                        <svg
                          viewBox="0 0 240 44"
                          className="w-full h-full overflow-visible"
                          preserveAspectRatio="none"
                        >
                          <rect
                            x={zoneRect.x}
                            y={zoneRect.y}
                            width={zoneRect.width}
                            height={zoneRect.height}
                            fill={isBull ? 'rgba(16,185,129,0.16)' : 'rgba(244,63,94,0.16)'}
                            stroke={isBull ? '#059669' : '#E11D48'}
                            strokeWidth="1"
                            strokeDasharray="3 2"
                            rx="2"
                          />
                          <text
                            x={zoneRect.x + zoneRect.width / 2}
                            y={zoneRect.y + zoneRect.height / 2 + 2.5}
                            textAnchor="middle"
                            fontSize="7.5"
                            fontFamily="monospace"
                            fontWeight="700"
                            className={
                              isBull
                                ? 'fill-emerald-700 dark:fill-emerald-400'
                                : 'fill-rose-700 dark:fill-rose-400'
                            }
                          >
                            OB ZONE
                          </text>
                          <path
                            d={pathD}
                            fill="none"
                            stroke={isBull ? '#10B981' : '#F43F5E'}
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                    </div>

                    {/* Footer S1 / ZONE / R1 R2 */}
                    <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-800/70 grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                      <div>
                        <div className="text-[10px] text-slate-500">S1</div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          ₹{formatZoneNum(pick.s1)}
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                          ZONE
                        </div>
                        <div className="font-semibold text-amber-700 dark:text-amber-300">
                          ₹{formatZoneNum(pick.zoneLow)}-{formatZoneNum(pick.zoneHigh)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-500">R1 / R2</div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          ₹{formatZoneNum(pick.r1)} / {formatZoneNum(pick.r2)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {displayedPicks.length === 0 && (
                <div className="py-12 text-center text-xs text-slate-500">
                  No trades match the active sector/filter criteria.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
