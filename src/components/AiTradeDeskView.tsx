import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Award,
  Brain,
  Briefcase,
  Calculator,
  Calendar,
  CandlestickChart as CandleIcon,
  ChevronDown,
  ChevronUp,
  Clock,
  FlaskConical,
  Globe,
  Landmark,
  Layers,
  Newspaper,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  OPTION_PAYOFF_CATEGORIES,
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
} from '../shared/optionStrategyDefs';
import { formatNativePrice } from '../shared/quantEngine';
import type {
  AiCatalystFeedItem,
  AiTradeHorizon,
  AiTradeRiskRatio,
  AiTradeScanSnapshot,
  AiTradeSegment,
  AiTradeSetup,
  AiTradeStyle,
  CatalystReasonCategory,
  OptionPayoffCategory,
  OptionPayoffStrategyId,
} from '../shared/types';
import { StrategyPayoffThumbnail } from './StrategyPayoffGrid';

interface AiTradeDeskViewProps {
  snapshot: AiTradeScanSnapshot | null;
  loading: boolean;
  minMovePct: number;
  preferredRatio: AiTradeRiskRatio;
  onChangeMinMovePct: (val: number) => void;
  onChangePreferredRatio: (ratio: AiTradeRiskRatio) => void;
  onRunScan: () => void;
  onInspectSetupChart: (setup: AiTradeSetup) => void;
  onStageOrderTicket: (setup: AiTradeSetup) => void;
  onAutoEnterAlgo: (setup: AiTradeSetup) => void;
  onSendToBacktester?: (setup: AiTradeSetup) => void;
}

const SEGMENT_TABS: Array<{ id: AiTradeSegment; label: string }> = [
  { id: 'ALL', label: 'All Segments' },
  { id: 'INDICES_OPTIONS', label: 'Indices PE/CE' },
  { id: 'STOCK_OPTIONS', label: 'NSE/BSE Stock PE/CE' },
  { id: 'COMMODITY_OPTIONS', label: 'Commodity PE/CE' },
  { id: 'CURRENCY', label: 'Currency' },
  { id: 'FUTURES', label: 'Futures (FUT)' },
  { id: 'BTST', label: 'BTST' },
  { id: 'HEDGING', label: 'Hedging' },
];

const STYLE_FILTERS: Array<{ id: 'ALL' | AiTradeStyle; label: string }> = [
  { id: 'ALL', label: 'All Styles' },
  { id: 'CALL', label: 'CALL (CE)' },
  { id: 'PUT', label: 'PUT (PE)' },
  { id: 'SELL', label: 'SELL / Write' },
  { id: 'BTST', label: 'BTST' },
  { id: 'HEDGING', label: 'HEDGING' },
  { id: 'FUT', label: 'FUT' },
];

const HORIZON_TABS: Array<{ id: 'ALL' | AiTradeHorizon; label: string; sub: string }> = [
  { id: 'ALL', label: 'All Horizons', sub: 'All' },
  { id: 'WEEKLY', label: 'Weekly AI Trades', sub: '1–7 Days' },
  { id: 'SHORT_TERM', label: 'Short Term AI Trades', sub: '1–4 Weeks' },
  { id: 'LONG_TERM', label: 'Long Term AI Trades', sub: '1–6 Months+' },
];

const REASON_FILTERS: Array<{ id: 'ALL' | CatalystReasonCategory; label: string }> = [
  { id: 'ALL', label: 'All Reasons' },
  { id: 'FII_DII', label: 'FII / DII Flow' },
  { id: 'CANDLESTICK_MTF', label: 'Candlestick MTF' },
  { id: 'POLITICAL_BUDGET', label: 'Political & Budget' },
  { id: 'WORLD_WAR_GEO', label: 'World / War / Geo' },
  { id: 'RESULTS_EARNINGS', label: 'Quarterly / Annual Results' },
  { id: 'DIVIDEND_BUYBACK_BONUS_SPLIT', label: 'Dividend / Buyback / Bonus / Split' },
  { id: 'CONTRACT_EVENT', label: 'Contracts & Events' },
  { id: 'OPTION_OI_PCR', label: 'Option OI / PCR' },
];

function getHorizonBadgeStyle(horizon: AiTradeHorizon): string {
  switch (horizon) {
    case 'WEEKLY':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30';
    case 'SHORT_TERM':
      return 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30';
    case 'LONG_TERM':
      return 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30';
  }
}

function getHorizonShortLabel(horizon: AiTradeHorizon): string {
  switch (horizon) {
    case 'WEEKLY':
      return 'WEEKLY';
    case 'SHORT_TERM':
      return 'SHORT TERM';
    case 'LONG_TERM':
      return 'LONG TERM';
  }
}

function formatIstDateTime(input?: string | null, withSeconds = false): string {
  if (!input) return 'Live IST';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return input;
  const formatted = d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  });
  return `${formatted} IST`;
}

function formatValidTillDate(iso: string, daysAhead: number): string {
  const base = new Date(iso);
  if (Number.isNaN(base.getTime())) return '';
  const target = new Date(base.getTime() + Math.max(1, daysAhead) * 86_400_000);
  return target.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatINRCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : val > 0 ? '+' : '';
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function formatINRAbs(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(2)}L`;
  return `₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function getReasonBadgeStyle(cat: CatalystReasonCategory): string {
  switch (cat) {
    case 'FII_DII':
      return 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25';
    case 'CANDLESTICK_MTF':
      return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
    case 'POLITICAL_BUDGET':
      return 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/25';
    case 'WORLD_WAR_GEO':
      return 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25';
    case 'RESULTS_EARNINGS':
      return 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25';
    case 'DIVIDEND_BUYBACK_BONUS_SPLIT':
      return 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/25';
    case 'CONTRACT_EVENT':
      return 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 border-cyan-500/25';
    case 'OPTION_OI_PCR':
      return 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25';
  }
}

function getReasonShortLabel(cat: CatalystReasonCategory): string {
  switch (cat) {
    case 'FII_DII':
      return 'FII/DII';
    case 'CANDLESTICK_MTF':
      return 'Candles';
    case 'POLITICAL_BUDGET':
      return 'Political/Budget';
    case 'WORLD_WAR_GEO':
      return 'World/Geo';
    case 'RESULTS_EARNINGS':
      return 'Results';
    case 'DIVIDEND_BUYBACK_BONUS_SPLIT':
      return 'Corp Action';
    case 'CONTRACT_EVENT':
      return 'Contract/Event';
    case 'OPTION_OI_PCR':
      return 'OI/PCR';
  }
}

function renderReasonIcon(cat: CatalystReasonCategory) {
  switch (cat) {
    case 'FII_DII':
      return <Layers className="w-3 h-3 shrink-0" />;
    case 'CANDLESTICK_MTF':
      return <CandleIcon className="w-3 h-3 shrink-0" />;
    case 'POLITICAL_BUDGET':
      return <Landmark className="w-3 h-3 shrink-0" />;
    case 'WORLD_WAR_GEO':
      return <Globe className="w-3 h-3 shrink-0" />;
    case 'RESULTS_EARNINGS':
      return <Newspaper className="w-3 h-3 shrink-0" />;
    case 'DIVIDEND_BUYBACK_BONUS_SPLIT':
      return <Award className="w-3 h-3 shrink-0" />;
    case 'CONTRACT_EVENT':
      return <Briefcase className="w-3 h-3 shrink-0" />;
    case 'OPTION_OI_PCR':
      return <Activity className="w-3 h-3 shrink-0" />;
  }
}

function getStrategyCategoryBadge(cat: OptionPayoffCategory): string {
  switch (cat) {
    case 'BULLISH':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'BEARISH':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    case 'NEUTRAL':
      return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30';
    case 'OTHERS':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
  }
}

function computePositionSizing(setup: AiTradeSetup, capitalINR: number, maxRiskPct: number) {
  const safeCap = Math.max(10_000, capitalINR || 150_000);
  const safeRiskPct = Math.max(0.25, Math.min(10, maxRiskPct || 1.5));
  const riskBudgetINR = (safeCap * safeRiskPct) / 100;
  const riskPerLot = Math.max(1, setup.minRiskINR);
  const recommendedLots = Math.max(1, Math.min(25, Math.floor(riskBudgetINR / riskPerLot) || 1));
  const capitalPerLot = setup.entryPrice * setup.lotSize;
  // Margin approximation for SELL/HEDGING/FUT vs Option Buy premium
  const estMarginPerLot =
    setup.action === 'BUY' && (setup.optionType === 'CE' || setup.optionType === 'PE')
      ? capitalPerLot
      : capitalPerLot * 0.22;
  const estimatedCapitalINR = Math.round(estMarginPerLot * recommendedLots);
  const totalRiskINR = Math.round(riskPerLot * recommendedLots);
  const totalProfit1to2INR = Math.round(setup.maxProfit1to2INR * recommendedLots);
  const totalProfit1to3INR = Math.round(setup.maxProfit1to3INR * recommendedLots);
  return {
    recommendedLots,
    estimatedCapitalINR,
    totalRiskINR,
    totalProfit1to2INR,
    totalProfit1to3INR,
  };
}

export const AiTradeDeskView: React.FC<AiTradeDeskViewProps> = ({
  snapshot,
  loading,
  minMovePct,
  preferredRatio,
  onChangeMinMovePct,
  onChangePreferredRatio,
  onRunScan,
  onInspectSetupChart,
  onStageOrderTicket,
  onAutoEnterAlgo,
  onSendToBacktester,
}) => {
  const [segmentFilter, setSegmentFilter] = useState<AiTradeSegment>('ALL');
  const [horizonFilter, setHorizonFilter] = useState<'ALL' | AiTradeHorizon>('ALL');
  const [styleFilter, setStyleFilter] = useState<'ALL' | AiTradeStyle>('ALL');
  const [strategyCategoryFilter, setStrategyCategoryFilter] = useState<'ALL' | OptionPayoffCategory>('ALL');
  const [strategyIdFilter, setStrategyIdFilter] = useState<'ALL' | OptionPayoffStrategyId>('ALL');
  const [reasonFilter, setReasonFilter] = useState<'ALL' | CatalystReasonCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [tradingCapitalINR, setTradingCapitalINR] = useState<number>(250000);
  const [maxRiskPct, setMaxRiskPct] = useState<number>(1.5);
  const [showStrategyMatrix, setShowStrategyMatrix] = useState<boolean>(true);
  const [showCatalystRadar, setShowCatalystRadar] = useState<boolean>(true);
  const [tableScrollWidth, setTableScrollWidth] = useState<number>(1685);
  const [colWidths, setColWidths] = useState<number[]>([240, 210, 205, 150, 130, 135, 135, 360, 120]);
  const [lhGutterWidth, setLhGutterWidth] = useState<number>(14);

  const verticalScrollRef = useRef<HTMLDivElement | null>(null);
  const horizontalTableRef = useRef<HTMLDivElement | null>(null);
  const headerScrollRef = useRef<HTMLDivElement | null>(null);
  const bottomScrollRailRef = useRef<HTMLDivElement | null>(null);
  const tableContentRef = useRef<HTMLTableElement | null>(null);
  const firstRowRef = useRef<HTMLTableRowElement | null>(null);
  const syncLockRef = useRef<'table' | 'bottom' | null>(null);

  const setups = snapshot?.setups ?? [];
  const catalystFeed: AiCatalystFeedItem[] = snapshot?.catalystFeed ?? [];

  const strategyMatchCounts = useMemo(() => {
    const map: Partial<Record<OptionPayoffStrategyId, number>> = {};
    for (const s of setups) {
      if (s.strategyPayoffId) {
        map[s.strategyPayoffId] = (map[s.strategyPayoffId] ?? 0) + 1;
      }
    }
    return map;
  }, [setups]);

  const categoryMatchCounts = useMemo(() => {
    const counts: Record<'ALL' | OptionPayoffCategory, number> = {
      ALL: setups.length,
      BULLISH: 0,
      BEARISH: 0,
      NEUTRAL: 0,
      OTHERS: 0,
    };
    for (const s of setups) {
      const cat = s.strategyCategory || 'OTHERS';
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [setups]);

  const visibleStrategyCards = useMemo(() => {
    const list =
      strategyCategoryFilter === 'ALL'
        ? OPTION_PAYOFF_STRATEGIES
        : OPTION_PAYOFF_STRATEGIES.filter((st) => st.category === strategyCategoryFilter);
    return list;
  }, [strategyCategoryFilter]);

  const filteredSetups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return setups.filter((s) => {
      if (horizonFilter !== 'ALL' && s.horizon !== horizonFilter) return false;
      if (segmentFilter !== 'ALL') {
        if (segmentFilter === 'CURRENCY') {
          if (s.segment !== 'CURRENCY' && !s.symbol.includes('INR')) return false;
        } else if (s.segment !== segmentFilter) {
          return false;
        }
      }
      if (styleFilter !== 'ALL' && s.tradeStyle !== styleFilter) return false;
      if (strategyCategoryFilter !== 'ALL' && s.strategyCategory !== strategyCategoryFilter) {
        return false;
      }
      if (strategyIdFilter !== 'ALL' && s.strategyPayoffId !== strategyIdFilter) {
        return false;
      }
      if (reasonFilter !== 'ALL') {
        const hasReason = (s.reasons ?? []).some((r) => r.category === reasonFilter);
        if (!hasReason) return false;
      }
      if (q) {
        const reasonText = (s.reasons ?? []).map((r) => `${r.label} ${r.detail}`).join(' ');
        const candleText = (s.candlestickSignals ?? [])
          .map((c) => `${c.timeframe} ${c.pattern}`)
          .join(' ');
        const hay = `${s.symbol} ${s.underlying} ${s.displayContract} ${s.segmentLabel} ${s.horizonLabel} ${s.holdingWindow} ${s.strategyName} ${s.strategyCategory} ${s.fiiDiiNote} ${s.technicalRationale} ${s.whySelectedSummary} ${reasonText} ${candleText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    setups,
    horizonFilter,
    segmentFilter,
    styleFilter,
    strategyCategoryFilter,
    strategyIdFilter,
    reasonFilter,
    searchQuery,
  ]);

  const horizonCounts = useMemo(() => {
    const counts: Record<'ALL' | AiTradeHorizon, number> = {
      ALL: setups.length,
      WEEKLY: 0,
      SHORT_TERM: 0,
      LONG_TERM: 0,
    };
    for (const s of setups) {
      if (s.horizon) counts[s.horizon] = (counts[s.horizon] ?? 0) + 1;
    }
    return counts;
  }, [setups]);

  const segmentCounts = useMemo(() => {
    const counts: Record<AiTradeSegment, number> = {
      ALL: setups.length,
      INDICES_OPTIONS: 0,
      STOCK_OPTIONS: 0,
      COMMODITY_OPTIONS: 0,
      CURRENCY: 0,
      FUTURES: 0,
      BTST: 0,
      HEDGING: 0,
    };
    for (const s of setups) {
      counts[s.segment] = (counts[s.segment] ?? 0) + 1;
    }
    return counts;
  }, [setups]);

  const catalystCategoryCounts = useMemo(() => {
    const counts: Partial<Record<CatalystReasonCategory, number>> = {};
    for (const item of catalystFeed) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [catalystFeed]);

  const dossier = snapshot?.fiiDiiDossier ?? null;

  useEffect(() => {
    const updateMetrics = () => {
      const tblW = tableContentRef.current?.scrollWidth ?? 0;
      const boxW = horizontalTableRef.current?.scrollWidth ?? 0;
      const nextWidth = Math.max(tblW, boxW, 1685);
      setTableScrollWidth(nextWidth);

      if (verticalScrollRef.current) {
        const sbW = Math.max(
          0,
          verticalScrollRef.current.offsetWidth - verticalScrollRef.current.clientWidth
        );
        if (sbW > 0) setLhGutterWidth(sbW);
      }

      if (firstRowRef.current && firstRowRef.current.children.length === 9) {
        const measured = Array.from(firstRowRef.current.children).map(
          (el) => Math.round(el.getBoundingClientRect().width * 10) / 10
        );
        if (measured.every((w) => w > 40)) {
          setColWidths((prev) =>
            prev.length === measured.length &&
            prev.every((v, i) => Math.abs(v - measured[i]) < 0.5)
              ? prev
              : measured
          );
        }
      }

      if (horizontalTableRef.current) {
        const sl = horizontalTableRef.current.scrollLeft;
        if (headerScrollRef.current) headerScrollRef.current.scrollLeft = sl;
        if (bottomScrollRailRef.current) bottomScrollRailRef.current.scrollLeft = sl;
      }
    };

    updateMetrics();
    const rafId = requestAnimationFrame(updateMetrics);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateMetrics);
      if (tableContentRef.current) ro.observe(tableContentRef.current);
      if (horizontalTableRef.current) ro.observe(horizontalTableRef.current);
      if (verticalScrollRef.current) ro.observe(verticalScrollRef.current);
      if (firstRowRef.current) ro.observe(firstRowRef.current);
      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
      };
    }
    return () => cancelAnimationFrame(rafId);
  }, [filteredSetups, preferredRatio]);

  const handleTableHorizontalScroll = () => {
    if (!horizontalTableRef.current) return;
    const sl = horizontalTableRef.current.scrollLeft;
    if (headerScrollRef.current) {
      headerScrollRef.current.scrollLeft = sl;
    }
    if (syncLockRef.current === 'bottom') {
      syncLockRef.current = null;
      return;
    }
    if (!bottomScrollRailRef.current) return;
    syncLockRef.current = 'table';
    bottomScrollRailRef.current.scrollLeft = sl;
    requestAnimationFrame(() => {
      if (syncLockRef.current === 'table') syncLockRef.current = null;
    });
  };

  const handleBottomRailScroll = () => {
    if (!bottomScrollRailRef.current) return;
    const sl = bottomScrollRailRef.current.scrollLeft;
    if (headerScrollRef.current) {
      headerScrollRef.current.scrollLeft = sl;
    }
    if (syncLockRef.current === 'table') {
      syncLockRef.current = null;
      return;
    }
    if (!horizontalTableRef.current) return;
    syncLockRef.current = 'bottom';
    horizontalTableRef.current.scrollLeft = sl;
    requestAnimationFrame(() => {
      if (syncLockRef.current === 'bottom') syncLockRef.current = null;
    });
  };

  const scrollVerticalStep = (deltaPx: number) => {
    if (!verticalScrollRef.current) return;
    verticalScrollRef.current.scrollBy({ top: deltaPx, behavior: 'smooth' });
  };

  const scrollVerticalEdge = (toBottom: boolean) => {
    if (!verticalScrollRef.current) return;
    verticalScrollRef.current.scrollTo({
      top: toBottom ? verticalScrollRef.current.scrollHeight : 0,
      behavior: 'smooth',
    });
  };

  const scrollHorizontalStep = (deltaPx: number) => {
    if (!horizontalTableRef.current) return;
    horizontalTableRef.current.scrollBy({ left: deltaPx, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4">
      {/* Header, Controls & Capital/Risk Position Sizer */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Brain className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                AI Cross-Asset Trade, 36-Strategy &amp; Deep Catalyst Research Desk
              </h2>
              {snapshot && (
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                    snapshot.aiResearchStatus === 'LIVE_GEMINI'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {snapshot.aiResearchStatus === 'LIVE_GEMINI'
                    ? `Gemini Deep Research Live (${snapshot.aiResearchModel})`
                    : snapshot.aiResearchStatus === 'KEY_REQUIRED'
                    ? 'Quant + FII/DII + Live Catalyst Feed Active'
                    : 'Quant + FII/DII Live (Gemini Retry Needed)'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Maps all 36 Bullish/Bearish/Neutral/Other option strategies across Weekly, Short Term &amp; Long Term horizons, Multi-Timeframe Candlesticks (5m/15m/1H/1D), FII/DII flows, Political/Budget, World/War news, Results, Dividends, Buybacks, Bonus, Splits &amp; Contract catalysts with strict ≥{minMovePct}% return / Min SL / {preferredRatio} R:R targets.
            </p>
            {snapshot && (
              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Scan Date &amp; Time: {formatIstDateTime(snapshot.generatedAt, true)}</span>
                </span>
                {dossier?.latestDate && (
                  <span className="text-slate-500 dark:text-slate-400">
                    · FII/DII Session Date: {dossier.latestDate}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Capital & Max Risk Sizer */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              <Calculator className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <label className="text-slate-500 dark:text-slate-400" htmlFor="ai-cap-input">
                Cap ₹
              </label>
              <input
                id="ai-cap-input"
                type="number"
                min={10000}
                step={25000}
                value={tradingCapitalINR}
                onChange={(e) => setTradingCapitalINR(Math.max(10000, Number(e.target.value) || 10000))}
                className="w-24 bg-transparent font-mono font-semibold text-slate-900 dark:text-white focus:outline-none border-b border-slate-300 dark:border-slate-700"
              />
              <label className="text-slate-500 dark:text-slate-400 ml-1" htmlFor="ai-risk-input">
                Risk%
              </label>
              <input
                id="ai-risk-input"
                type="number"
                min={0.25}
                max={10}
                step={0.25}
                value={maxRiskPct}
                onChange={(e) =>
                  setMaxRiskPct(Math.max(0.25, Math.min(10, Number(e.target.value) || 1)))
                }
                className="w-12 bg-transparent font-mono font-semibold text-slate-900 dark:text-white focus:outline-none border-b border-slate-300 dark:border-slate-700"
              />
            </div>

            {/* Min Return Filter (>= 0.7%) */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="text-slate-600 dark:text-slate-400">Min Target:</span>
              <select
                aria-label="Minimum target return percentage"
                value={String(minMovePct)}
                onChange={(e) => onChangeMinMovePct(Number(e.target.value))}
                className="bg-transparent font-mono font-semibold text-slate-900 dark:text-white focus:outline-none"
              >
                <option value="0.7" className="dark:bg-slate-900">≥ 0.7%</option>
                <option value="1.0" className="dark:bg-slate-900">≥ 1.0%</option>
                <option value="1.5" className="dark:bg-slate-900">≥ 1.5%</option>
                <option value="2.5" className="dark:bg-slate-900">≥ 2.5%</option>
                <option value="5.0" className="dark:bg-slate-900">≥ 5.0%</option>
              </select>
            </div>

            {/* R:R Toggle 1:2 vs 1:3 */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              {(['1:2', '1:3'] as AiTradeRiskRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onChangePreferredRatio(ratio)}
                  className={`px-2.5 py-1 rounded-md font-mono font-semibold transition-colors ${
                    preferredRatio === ratio
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  R:R {ratio}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onRunScan}
              disabled={loading}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Deep Researching...' : 'Run Deep Research Scan'}</span>
            </button>
          </div>
        </div>

        {snapshot?.aiResearchError && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            {snapshot.aiResearchError}
          </div>
        )}
      </section>

      {/* FII / DII Deep Research & Technical Analysis 3-Column Intelligence Grid */}
      {dossier && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Column 1: FII / DII Cash & F&O Positioning */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  FII / DII Flow &amp; Participant OI
                </h3>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  dossier.technicalBias === 'BULLISH'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : dossier.technicalBias === 'BEARISH'
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                }`}
              >
                {dossier.technicalBias} · {dossier.flowRegime.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">FII Cash Net</div>
                <div
                  className={`font-bold mt-0.5 ${
                    dossier.fiiNetCashCr >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {dossier.fiiNetCashCr >= 0 ? '+' : ''}₹{dossier.fiiNetCashCr.toLocaleString('en-IN')} Cr
                </div>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">DII Cash Net</div>
                <div
                  className={`font-bold mt-0.5 ${
                    dossier.diiNetCashCr >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {dossier.diiNetCashCr >= 0 ? '+' : ''}₹{dossier.diiNetCashCr.toLocaleString('en-IN')} Cr
                </div>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Combined</div>
                <div
                  className={`font-bold mt-0.5 ${
                    dossier.combinedNetCashCr >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {dossier.combinedNetCashCr >= 0 ? '+' : ''}₹{dossier.combinedNetCashCr.toLocaleString('en-IN')} Cr
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">FII Index Futures Long Ratio</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {dossier.fiiLongShortRatioPct}% Long ({dossier.fiiIndexNetContracts >= 0 ? '+' : ''}
                  {dossier.fiiIndexNetContracts.toLocaleString('en-IN')} Net)
                </span>
              </div>
              <div className="h-2 rounded-full bg-rose-500/30 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.min(100, Math.max(5, dossier.fiiLongShortRatioPct))}%` }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <div>
                  FII Stock Fut Net: {dossier.fiiStockNetContracts >= 0 ? '+' : ''}
                  {dossier.fiiStockNetContracts.toLocaleString('en-IN')}
                </div>
                <div>
                  DII Deriv Net: {dossier.diiNetDerivativesContracts >= 0 ? '+' : ''}
                  {dossier.diiNetDerivativesContracts.toLocaleString('en-IN')}
                </div>
                <div>
                  FII Call L-S: {dossier.fiiCallLongMinusShort >= 0 ? '+' : ''}
                  {dossier.fiiCallLongMinusShort.toLocaleString('en-IN')}
                </div>
                <div>
                  FII Put L-S: {dossier.fiiPutLongMinusShort >= 0 ? '+' : ''}
                  {dossier.fiiPutLongMinusShort.toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          </div>

          {/* Column 2: Technical Levels, Institutional Walls & Upcoming Expiry/Holidays */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  Technicals, Expiries &amp; OI Walls
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                VIX {dossier.indiaVix.toFixed(2)} · PCR {dossier.niftyPcrOI}
              </span>
            </div>

            <div className="text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 font-mono tabular-nums">
                <span className="font-semibold text-slate-900 dark:text-white">
                  NIFTY50 ₹{dossier.niftyAnchorPrice.toLocaleString('en-IN')}
                </span>
                <span className="text-blue-600 dark:text-blue-400">
                  RSI(14) {dossier.niftyRsi14} · {dossier.niftyEmaTrend.replace(/_/g, ' ')}
                </span>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Upcoming Weekly / Monthly Expiries
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
                  {dossier.upcomingExpiries.slice(0, 6).map((exp) => (
                    <div
                      key={`${exp.symbol}-${exp.expiry}`}
                      className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{exp.symbol}</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {exp.expiry} ({exp.daysToExpiry}d)
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {(dossier.topDemandZones.length > 0 || dossier.topSupplyZones.length > 0) && (
                <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
                  <div className="p-2 rounded bg-emerald-500/10 border border-emerald-500/25">
                    <div className="font-sans font-semibold text-emerald-700 dark:text-emerald-300">
                      Demand (Put Walls)
                    </div>
                    {dossier.topDemandZones.slice(0, 2).map((z) => (
                      <div key={z.symbol} className="text-slate-700 dark:text-slate-200">
                        {z.symbol}: {z.strike.toLocaleString('en-IN')}
                      </div>
                    ))}
                  </div>
                  <div className="p-2 rounded bg-rose-500/10 border border-rose-500/25">
                    <div className="font-sans font-semibold text-rose-700 dark:text-rose-300">
                      Supply (Call Walls)
                    </div>
                    {dossier.topSupplyZones.slice(0, 2).map((z) => (
                      <div key={z.symbol} className="text-slate-700 dark:text-slate-200">
                        {z.symbol}: {z.strike.toLocaleString('en-IN')}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Column 3: Gemini AI Deep Research Synthesis */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  AI Deep Research Synthesis
                </h3>
              </div>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {snapshot?.totalScannedSymbols ?? 0} Symbols · {filteredSetups.length} Setups
              </span>
            </div>

            {dossier.aiDeepResearchSummary ? (
              <div className="space-y-2 text-xs leading-relaxed">
                <p className="text-slate-700 dark:text-slate-200">{dossier.aiDeepResearchSummary}</p>
                {dossier.aiMacroCatalystNote && (
                  <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/25 text-[11px] text-blue-900 dark:text-blue-200">
                    <span className="font-semibold">Global/Policy Catalyst:</span> {dossier.aiMacroCatalystNote}
                  </div>
                )}
                {dossier.aiStrategyGuidance && (
                  <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-900 dark:text-emerald-200">
                    <span className="font-semibold">36-Strategy Guidance:</span> {dossier.aiStrategyGuidance}
                  </div>
                )}
              </div>
            ) : (
              <ul className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                {dossier.technicalSignals.map((sig, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                    <span>{sig}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Live Catalyst & Corporate Action Intelligence Radar */}
      {catalystFeed.length > 0 && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Newspaper className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                Live News, Political/Budget, World/War, Results &amp; Corporate Action Radar ({catalystFeed.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    'POLITICAL_BUDGET',
                    'WORLD_WAR_GEO',
                    'RESULTS_EARNINGS',
                    'DIVIDEND_BUYBACK_BONUS_SPLIT',
                    'CONTRACT_EVENT',
                    'FII_DII',
                  ] as CatalystReasonCategory[]
                ).map((cat) => {
                  const cnt = catalystCategoryCounts[cat] ?? 0;
                  if (cnt === 0) return null;
                  const active = reasonFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setReasonFilter(active ? 'ALL' : cat)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border transition-all ${
                        active
                          ? 'ring-2 ring-blue-500 ' + getReasonBadgeStyle(cat)
                          : getReasonBadgeStyle(cat)
                      }`}
                    >
                      {renderReasonIcon(cat)}
                      <span>
                        {getReasonShortLabel(cat)} ({cnt})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCatalystRadar((v) => !v)}
              className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
            >
              <span>{showCatalystRadar ? 'Hide Feed' : 'Show Feed'}</span>
              {showCatalystRadar ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {showCatalystRadar && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {catalystFeed.slice(0, 9).map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    if (item.relatedSymbols.length > 0) {
                      setSearchQuery(item.relatedSymbols[0]);
                    } else {
                      setReasonFilter(item.category);
                    }
                  }}
                  title="Click to filter AI trades affected by this catalyst"
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-blue-500/40 cursor-pointer transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${getReasonBadgeStyle(
                        item.category
                      )}`}
                    >
                      {renderReasonIcon(item.category)}
                      <span>{item.categoryLabel}</span>
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold ${
                        item.impactBias === 'BULLISH'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : item.impactBias === 'BEARISH'
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : item.impactBias === 'VOLATILE'
                          ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.impactBias}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                    {item.headline}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    <span className="truncate">
                      {item.source} · {formatIstDateTime(item.publishedAt)}
                    </span>
                    {item.relatedSymbols.length > 0 && (
                      <span className="text-blue-600 dark:text-blue-400 font-semibold shrink-0">
                        {item.relatedSymbols.slice(0, 3).join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 36 Option Payoff Strategy Symbol Explorer & Selector */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-900 dark:text-white mr-1">
              36 Strategy Payoff Symbols:
            </span>
            <button
              type="button"
              onClick={() => {
                setStrategyCategoryFilter('ALL');
                setStrategyIdFilter('ALL');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                strategyCategoryFilter === 'ALL' && strategyIdFilter === 'ALL'
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              All 36 ({categoryMatchCounts.ALL})
            </button>
            {OPTION_PAYOFF_CATEGORIES.map((cat) => {
              const active = strategyCategoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setStrategyCategoryFilter(active ? 'ALL' : cat.id);
                    setStrategyIdFilter('ALL');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    active
                      ? cat.id === 'BULLISH'
                        ? 'bg-emerald-600 text-white'
                        : cat.id === 'BEARISH'
                        ? 'bg-rose-600 text-white'
                        : cat.id === 'NEUTRAL'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-amber-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.label} ({categoryMatchCounts[cat.id]})
                </button>
              );
            })}
            {strategyIdFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setStrategyIdFilter('ALL')}
                className="px-2 py-1 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[11px] font-semibold"
              >
                Clear Strategy: {OPTION_PAYOFF_STRATEGY_MAP[strategyIdFilter]?.name} ×
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowStrategyMatrix((v) => !v)}
            className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
          >
            <span>{showStrategyMatrix ? 'Compact Symbols' : 'Expand All 36 Symbols'}</span>
            {showStrategyMatrix ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showStrategyMatrix && (
          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-9 xl:grid-cols-12 gap-1.5">
            {visibleStrategyCards.map((strat) => {
              const cnt = strategyMatchCounts[strat.id] ?? 0;
              const isSelected = strategyIdFilter === strat.id;
              return (
                <button
                  key={strat.id}
                  type="button"
                  onClick={() => setStrategyIdFilter(isSelected ? 'ALL' : strat.id)}
                  title={`${strat.name} (${strat.category}) — ${strat.shortDesc}`}
                  className={`rounded-lg border p-1.5 flex flex-col items-center justify-between text-center transition-all ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 ring-1 ring-blue-500'
                      : cnt > 0
                      ? 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 hover:border-blue-400'
                      : 'border-slate-200/60 dark:border-slate-800/60 bg-white/50 dark:bg-slate-950/30 opacity-65 hover:opacity-100'
                  }`}
                >
                  <StrategyPayoffThumbnail strategy={strat} className="w-11 h-7" />
                  <div className="text-[9.5px] font-semibold text-slate-800 dark:text-slate-200 leading-tight line-clamp-2 mt-0.5">
                    {strat.name}
                  </div>
                  <div
                    className={`mt-0.5 text-[9px] font-mono px-1 rounded ${
                      cnt > 0
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {cnt} {cnt === 1 ? 'pick' : 'picks'}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Filter Bar: Horizons (Weekly/Short/Long Term) + Segments + Styles + Reasons + Search */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
        {/* Horizon Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800/80">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mr-1">
            AI Trade Horizon:
          </span>
          {HORIZON_TABS.map((ht) => {
            const active = horizonFilter === ht.id;
            return (
              <button
                key={ht.id}
                type="button"
                onClick={() => setHorizonFilter(ht.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  active
                    ? ht.id === 'WEEKLY'
                      ? 'bg-sky-600 text-white'
                      : ht.id === 'SHORT_TERM'
                      ? 'bg-violet-600 text-white'
                      : ht.id === 'LONG_TERM'
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span>{ht.label}</span>
                <span className="text-[10px] opacity-80 font-mono">
                  ({horizonCounts[ht.id] ?? 0} · {ht.sub})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {SEGMENT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSegmentFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  segmentFilter === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label} ({segmentCounts[tab.id] ?? 0})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              aria-label="Filter AI trades by catalyst reason"
              value={reasonFilter}
              onChange={(e) => setReasonFilter(e.target.value as 'ALL' | CatalystReasonCategory)}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {REASON_FILTERS.map((rf) => (
                <option key={rf.id} value={rf.id}>
                  {rf.label}
                </option>
              ))}
            </select>

            <div className="relative flex-1 sm:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search symbol, strategy, news, candle..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
              Trade Style:
            </span>
            {STYLE_FILTERS.map((sf) => (
              <button
                key={sf.id}
                type="button"
                onClick={() => setStyleFilter(sf.id)}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                  styleFilter === sf.id
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {sf.label}
              </button>
            ))}
          </div>

          {(horizonFilter !== 'ALL' ||
            segmentFilter !== 'ALL' ||
            styleFilter !== 'ALL' ||
            strategyCategoryFilter !== 'ALL' ||
            strategyIdFilter !== 'ALL' ||
            reasonFilter !== 'ALL' ||
            searchQuery.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setHorizonFilter('ALL');
                setSegmentFilter('ALL');
                setStyleFilter('ALL');
                setStrategyCategoryFilter('ALL');
                setStrategyIdFilter('ALL');
                setReasonFilter('ALL');
                setSearchQuery('');
              }}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              Reset All Filters
            </button>
          )}
        </div>
      </section>

      {/* Multi-Column AI Trade Ledger with Frozen Sticky Header & Left-Hand Vertical Scrollbar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
        {/* Sticky Frozen Header Block (stays visible when scrolling page OR scrolling table rows) */}
        <div className="sticky top-14 z-20 bg-white dark:bg-[#111827] rounded-t-xl border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Ranked AI Trade Setups ({filteredSetups.length})
              </h3>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 text-[10px] font-semibold">
                ← LH Vertical Up/Down Scroll · Bottom LH/RH Scroll →
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => scrollVerticalStep(-320)}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1"
                  title="Scroll Up"
                >
                  <ArrowUp className="w-3 h-3" />
                  <span>Up</span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollVerticalStep(320)}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1"
                  title="Scroll Down"
                >
                  <ArrowDown className="w-3 h-3" />
                  <span>Down</span>
                </button>
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Min Target ≥ {minMovePct.toFixed(1)}% · Ratio {preferredRatio} · Capital {formatINRAbs(tradingCapitalINR)} @ {maxRiskPct}% Risk
              </span>
            </div>
          </div>

          {/* Frozen Column Header Row (synced horizontally with table & offset for LH scrollbar) */}
          <div className="flex bg-slate-50 dark:bg-slate-900">
            <div
              aria-hidden="true"
              style={{ width: `${lhGutterWidth}px` }}
              className="shrink-0 bg-slate-100 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800"
            />
            <div
              ref={headerScrollRef}
              onWheel={(e) => {
                if (horizontalTableRef.current && Math.abs(e.deltaX) > 0) {
                  horizontalTableRef.current.scrollLeft += e.deltaX;
                }
              }}
              className="flex-1 min-w-0 overflow-x-hidden"
            >
              <table
                style={{ width: `${tableScrollWidth}px`, tableLayout: 'fixed' }}
                className="text-xs"
              >
                <colgroup>
                  {colWidths.map((w, idx) => (
                    <col key={idx} style={{ width: `${w}px` }} />
                  ))}
                </colgroup>
                <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">
                      36-Strategy Symbol &amp; Style
                    </th>
                    <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">
                      Contract / Horizon
                    </th>
                    <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">
                      Diagnostic &amp; FII/DII
                    </th>
                    <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                      Entry &amp; Lot Size
                    </th>
                    <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                      Min SL (Risk)
                    </th>
                    <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                      Target 1 (1:2)
                    </th>
                    <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                      Target 2 (1:3)
                    </th>
                    <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">
                      Why AI Selected · MTF Candlesticks &amp; Catalysts
                    </th>
                    <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                      AI Trade Action
                    </th>
                  </tr>
                </thead>
              </table>
            </div>
          </div>
        </div>

        {/* Left-Hand (LH) Vertical Up/Down Scroll Wrapper (dir=rtl forces scrollbar to LH side) */}
        <div
          ref={verticalScrollRef}
          style={{ direction: 'rtl' }}
          className="max-h-[64vh] overflow-y-scroll overflow-x-hidden ai-trade-scrollbar rounded-b-xl"
        >
          {/* Inner Left-to-Right Horizontal Table Scroller */}
          <div
            ref={horizontalTableRef}
            onScroll={handleTableHorizontalScroll}
            style={{ direction: 'ltr' }}
            className="overflow-x-auto ai-trade-scrollbar"
          >
            <table ref={tableContentRef} className="w-full text-xs">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredSetups.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {loading
                      ? 'Scanning live market feeds, 5m/15m/1H/1D candlesticks, FII/DII OI, corporate actions, news catalysts & Gemini research...'
                      : 'No setups match this filter. Try Reset All Filters or selecting All Segments.'}
                  </td>
                </tr>
              ) : (
                filteredSetups.map((setup, rowIdx) => {
                  const isBuy = setup.action === 'BUY';
                  const activeTargetPx =
                    preferredRatio === '1:3' ? setup.target2Price : setup.target1Price;
                  const activeRewardPct =
                    preferredRatio === '1:3' ? setup.reward2Pct : setup.reward1Pct;
                  const stratDef =
                    OPTION_PAYOFF_STRATEGY_MAP[setup.strategyPayoffId] ??
                    OPTION_PAYOFF_STRATEGY_MAP.BUY_CALL;
                  const sizing = computePositionSizing(setup, tradingCapitalINR, maxRiskPct);
                  const diag = setup.diagnostic;

                  return (
                    <tr
                      key={setup.id}
                      ref={rowIdx === 0 ? firstRowRef : undefined}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/35 align-top transition-colors"
                    >
                      {/* 36-Strategy Symbol & Style */}
                      <td className="py-3 px-3 whitespace-nowrap min-w-[240px]">
                        <div className="flex items-start gap-2">
                          <div className="p-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0">
                            <StrategyPayoffThumbnail strategy={stratDef} className="w-12 h-8" />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center gap-1">
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${getStrategyCategoryBadge(
                                  setup.strategyCategory
                                )}`}
                              >
                                {setup.strategyCategory}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white text-[11px]">
                                {setup.strategyName}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                  isBuy
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {isBuy ? (
                                  <ArrowUpRight className="w-3 h-3" />
                                ) : (
                                  <ArrowDownRight className="w-3 h-3" />
                                )}
                                {setup.action} · {setup.tradeStyle}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                {setup.segmentLabel}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {setup.exchange} · 1 Lot = {setup.lotSize.toLocaleString('en-IN')}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Contract / Expiry / Horizon & Date-Time */}
                      <td className="py-3 px-3 whitespace-nowrap min-w-[210px]">
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {setup.displayContract}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${getHorizonBadgeStyle(
                              setup.horizon ?? 'WEEKLY'
                            )}`}
                          >
                            {getHorizonShortLabel(setup.horizon ?? 'WEEKLY')}
                          </span>
                          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            {setup.holdingWindow || `${setup.daysToExpiry}D`}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          Exp: {setup.expiry} ({setup.daysToExpiry}D) · Till {formatValidTillDate(setup.generatedAt, setup.daysToExpiry)}
                        </div>
                        <div className="text-[10px] font-mono text-blue-600 dark:text-blue-400 mt-0.5">
                          Signal: {formatIstDateTime(setup.generatedAt)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          Spot {formatNativePrice(setup.spotPrice, 'INR')}
                        </div>
                      </td>

                      {/* Diagnostic & FII/DII */}
                      <td className="py-3 px-3 min-w-[205px]">
                        <div className="flex flex-wrap items-center gap-1 font-mono tabular-nums">
                          <span className="px-1.5 py-0.5 rounded bg-blue-600/15 text-blue-700 dark:text-blue-300 font-bold text-[10.5px]">
                            {setup.confidenceScore}/100
                          </span>
                          {diag && (
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                                diag.readinessLabel === 'OPTIMAL'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : diag.readinessLabel === 'HIGH_VOLATILITY'
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {diag.readinessLabel === 'OPTIMAL' ? (
                                <ShieldCheck className="w-2.5 h-2.5" />
                              ) : (
                                <ShieldAlert className="w-2.5 h-2.5" />
                              )}
                              {diag.readinessLabel.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] font-semibold text-indigo-600 dark:text-indigo-300 mt-1">
                          {setup.fiiDiiAlignment.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[10.5px] text-slate-600 dark:text-slate-300 mt-0.5 max-w-[205px] leading-snug">
                          {setup.fiiDiiNote}
                        </div>
                        {diag && (
                          <div className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {diag.ivRegime.replace(/_/g, ' ')} · Net Exp +{diag.netExpectancyAfterCostsPct}%
                          </div>
                        )}
                      </td>

                      {/* Entry & Capital Sizing */}
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap min-w-[150px]">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatNativePrice(setup.entryPrice, 'INR')}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {preferredRatio}: {formatNativePrice(activeTargetPx, 'INR')} (+{activeRewardPct.toFixed(2)}%)
                        </div>
                        <div className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold mt-0.5">
                          Rec: {sizing.recommendedLots} Lot{sizing.recommendedLots > 1 ? 's' : ''} ({formatINRAbs(sizing.estimatedCapitalINR)})
                        </div>
                      </td>

                      {/* Min SL */}
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap min-w-[130px]">
                        <div className="font-bold text-rose-600 dark:text-rose-400">
                          {formatNativePrice(setup.stopLossPrice, 'INR')}
                        </div>
                        <div className="text-[10px] text-rose-600/80 dark:text-rose-400/80">
                          -{setup.riskPct.toFixed(2)}% ({setup.minSlPoints} pts)
                        </div>
                        <div className="text-[10px] text-slate-500">
                          1 Lot {formatINRCompact(-setup.minRiskINR)}
                        </div>
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">
                          Sized -{formatINRAbs(sizing.totalRiskINR)}
                        </div>
                      </td>

                      {/* Target 1 (1:2) */}
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap min-w-[135px] ${
                          preferredRatio === '1:2' ? 'bg-emerald-500/5' : ''
                        }`}
                      >
                        <div className="font-bold text-emerald-600 dark:text-emerald-400">
                          {formatNativePrice(setup.target1Price, 'INR')}
                        </div>
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          +{setup.reward1Pct.toFixed(2)}% (1:2)
                        </div>
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                          1 Lot {formatINRCompact(setup.maxProfit1to2INR)}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Sized {formatINRCompact(sizing.totalProfit1to2INR)}
                        </div>
                      </td>

                      {/* Target 2 (1:3) */}
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap min-w-[135px] ${
                          preferredRatio === '1:3' ? 'bg-emerald-500/5' : ''
                        }`}
                      >
                        <div className="font-bold text-emerald-700 dark:text-emerald-300">
                          {formatNativePrice(setup.target2Price, 'INR')}
                        </div>
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                          +{setup.reward2Pct.toFixed(2)}% (1:3)
                        </div>
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                          1 Lot {formatINRCompact(setup.maxProfit1to3INR)}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Sized {formatINRCompact(sizing.totalProfit1to3INR)}
                        </div>
                      </td>

                      {/* Why AI Selected + MTF Candlesticks + Catalysts + Technicals */}
                      <td className="py-3 px-3 text-[11px] leading-relaxed space-y-1.5 min-w-[360px]">
                        {/* Top Tech Strip */}
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          <span>RSI {setup.rsi14}</span>
                          <span>·</span>
                          <span>PCR {setup.pcr}</span>
                          <span>·</span>
                          <span>IV {setup.iv.toFixed(1)}%</span>
                          <span>·</span>
                          <span>{setup.buildupLabel}</span>
                          {diag && (
                            <>
                              <span>·</span>
                              <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                {diag.mtfAlignmentText}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Multi-Timeframe Candlestick Matrix */}
                        {setup.candlestickSignals && setup.candlestickSignals.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {setup.candlestickSignals.map((cs) => (
                              <span
                                key={`${setup.id}-${cs.timeframe}`}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[9.5px] font-semibold border ${
                                  cs.bias === 'BULLISH'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                    : cs.bias === 'BEARISH'
                                    ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300/60 dark:border-slate-700'
                                }`}
                              >
                                <span className="font-bold">{cs.timeframe}</span>
                                <span>{cs.pattern}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Structured AI Reasons (FII/DII, Political, World/War, Results, Div/Bonus/Split, Contracts) */}
                        {setup.reasons && setup.reasons.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {setup.reasons.map((r, idx) => (
                              <span
                                key={`${setup.id}-r-${idx}`}
                                title={r.detail}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${getReasonBadgeStyle(
                                  r.category
                                )}`}
                              >
                                {renderReasonIcon(r.category)}
                                <span>{r.label}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Hedge / Multi-Leg Structure */}
                        {setup.hedgeLegSummary && (
                          <div className="px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/25 font-mono text-[10px] text-indigo-800 dark:text-indigo-200">
                            {setup.hedgeLegSummary}
                          </div>
                        )}

                        {/* Why AI Selected Summary + Research Thesis */}
                        <div className="text-slate-800 dark:text-slate-200">
                          <span className="font-semibold text-blue-700 dark:text-blue-300">
                            Why AI Picked:{' '}
                          </span>
                          {setup.whySelectedSummary}
                        </div>

                        {setup.aiDeepResearchThesis && (
                          <p className="text-slate-600 dark:text-slate-300 text-[10.5px]">
                            {setup.aiDeepResearchThesis}
                          </p>
                        )}

                        {/* Diagnostic Warnings */}
                        {diag && diag.warnings.length > 0 && (
                          <div className="flex items-start gap-1 text-[10px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded px-1.5 py-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{diag.warnings.join(' · ')}</span>
                          </div>
                        )}

                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold">Invalidation:</span> {setup.invalidationTrigger}
                        </div>
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3 px-3 text-right whitespace-nowrap min-w-[120px]">
                        <div className="flex flex-col items-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectSetupChart(setup)}
                            className="w-24 px-2 py-1 rounded bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                          >
                            <CandleIcon className="w-3 h-3" />
                            <span>Chart</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onStageOrderTicket(setup)}
                            className="w-24 px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Stage Order</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onAutoEnterAlgo(setup)}
                            className="w-24 px-2 py-1 rounded bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                          >
                            <Play className="w-3 h-3" />
                            <span>Enter Algo</span>
                          </button>
                          {onSendToBacktester && (
                            <button
                              type="button"
                              onClick={() => onSendToBacktester(setup)}
                              className="w-24 px-2 py-1 rounded bg-indigo-500/12 hover:bg-indigo-500/22 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold flex items-center justify-center gap-1"
                            >
                              <FlaskConical className="w-3 h-3" />
                              <span>Backtest</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Sticky Bottom-of-Screen LH ↔ RH Horizontal & Quick Up/Down Scroll Bar */}
      <div className="sticky bottom-0 z-30 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 shadow-lg space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Table Scroll Controls:
            </span>
            <button
              type="button"
              onClick={() => scrollHorizontalStep(-360)}
              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>LH</span>
            </button>
            <button
              type="button"
              onClick={() => scrollHorizontalStep(360)}
              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 transition-colors"
            >
              <span>RH</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollVerticalEdge(false)}
              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 transition-colors"
            >
              <ArrowUp className="w-3 h-3" />
              <span>Top</span>
            </button>
            <button
              type="button"
              onClick={() => scrollVerticalStep(-360)}
              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-semibold"
            >
              Up
            </button>
            <button
              type="button"
              onClick={() => scrollVerticalStep(360)}
              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-semibold"
            >
              Down
            </button>
            <button
              type="button"
              onClick={() => scrollVerticalEdge(true)}
              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 transition-colors"
            >
              <ArrowDown className="w-3 h-3" />
              <span>Bottom</span>
            </button>
          </div>
        </div>

        {/* Always-Visible Synchronized LH ↔ RH Horizontal Scrollbar Track at Bottom of Screen */}
        <div
          ref={bottomScrollRailRef}
          onScroll={handleBottomRailScroll}
          aria-label="Horizontal LH to RH scroll bar for AI Trade table"
          className="w-full overflow-x-scroll overflow-y-hidden ai-trade-scrollbar"
        >
          <div style={{ width: `${tableScrollWidth}px`, height: '2px' }} />
        </div>
      </div>
    </div>
  );
};

interface OverviewAiTradeColumnProps {
  snapshot: AiTradeScanSnapshot | null;
  loading: boolean;
  preferredRatio: AiTradeRiskRatio;
  onChangePreferredRatio: (ratio: AiTradeRiskRatio) => void;
  onRunScan: () => void;
  onInspectSetupChart: (setup: AiTradeSetup) => void;
  onStageOrderTicket: (setup: AiTradeSetup) => void;
  onOpenFullDesk: () => void;
}

export const OverviewAiTradeColumn: React.FC<OverviewAiTradeColumnProps> = ({
  snapshot,
  loading,
  preferredRatio,
  onChangePreferredRatio,
  onRunScan,
  onInspectSetupChart,
  onStageOrderTicket,
  onOpenFullDesk,
}) => {
  const dossier = snapshot?.fiiDiiDossier ?? null;
  const picks = useMemo(() => {
    if (!snapshot) return [];
    const chosen: AiTradeSetup[] = [];
    const seen = new Set<string>();
    const preferredHorizons: AiTradeHorizon[] = ['WEEKLY', 'SHORT_TERM', 'LONG_TERM'];
    for (const h of preferredHorizons) {
      const match = snapshot.setups.find((s) => s.horizon === h && !seen.has(s.id));
      if (match) {
        seen.add(match.id);
        chosen.push(match);
      }
    }
    const preferredOrder: AiTradeSetup['segment'][] = [
      'INDICES_OPTIONS',
      'STOCK_OPTIONS',
      'COMMODITY_OPTIONS',
      'CURRENCY',
      'BTST',
      'HEDGING',
      'FUTURES',
    ];
    for (const seg of preferredOrder) {
      if (chosen.length >= 6) break;
      const match = snapshot.setups.find((s) => s.segment === seg && !seen.has(s.id));
      if (match) {
        seen.add(match.id);
        chosen.push(match);
      }
    }
    return chosen.slice(0, 6);
  }, [snapshot]);

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <div>
            <div className="flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI Trade &amp; FII/DII Desk
              </h3>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Weekly · Short/Long Term · 36-Strategy · {preferredRatio} R:R
            </div>
            {snapshot?.generatedAt && (
              <div className="text-[10px] font-mono text-blue-600 dark:text-blue-400 mt-0.5">
                {formatIstDateTime(snapshot.generatedAt)}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-mono">
              {(['1:2', '1:3'] as AiTradeRiskRatio[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangePreferredRatio(r)}
                  className={`px-1.5 py-0.5 rounded font-semibold ${
                    preferredRatio === r
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onRunScan}
              disabled={loading}
              aria-label="Refresh AI Trade Scan"
              className="p-1.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Live FII / DII Summary Strip */}
        {dossier && (
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans font-semibold text-slate-700 dark:text-slate-300">
                FII / DII Research
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  dossier.technicalBias === 'BULLISH'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : dossier.technicalBias === 'BEARISH'
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                }`}
              >
                {dossier.technicalBias} · {dossier.fiiLongShortRatioPct}% FII Long
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums">
              <div
                className={
                  dossier.fiiNetCashCr >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                FII: {dossier.fiiNetCashCr >= 0 ? '+' : ''}₹{dossier.fiiNetCashCr.toLocaleString('en-IN')} Cr
              </div>
              <div
                className={
                  dossier.diiNetCashCr >= 0
                    ? 'text-emerald-600 dark:text-emerald-400 text-right'
                    : 'text-rose-600 dark:text-rose-400 text-right'
                }
              >
                DII: {dossier.diiNetCashCr >= 0 ? '+' : ''}₹{dossier.diiNetCashCr.toLocaleString('en-IN')} Cr
              </div>
            </div>
          </div>
        )}

        {/* Top AI Setups List */}
        <div className="space-y-2">
          {picks.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {loading
                ? 'Analyzing live multi-asset F&O, 36 strategies & catalysts...'
                : 'Click refresh to run AI Trade scan.'}
            </div>
          ) : (
            picks.map((setup) => {
              const targetPx = preferredRatio === '1:3' ? setup.target2Price : setup.target1Price;
              const rewardPct = preferredRatio === '1:3' ? setup.reward2Pct : setup.reward1Pct;
              const maxProfit =
                preferredRatio === '1:3' ? setup.maxProfit1to3INR : setup.maxProfit1to2INR;
              const isBuy = setup.action === 'BUY';
              const stratDef =
                OPTION_PAYOFF_STRATEGY_MAP[setup.strategyPayoffId] ??
                OPTION_PAYOFF_STRATEGY_MAP.BUY_CALL;
              const topReason = setup.reasons?.[0] ?? null;

              return (
                <div
                  key={setup.id}
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-blue-500/40 transition-colors space-y-1.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <StrategyPayoffThumbnail
                        strategy={stratDef}
                        className="w-10 h-7 shrink-0 rounded bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-0.5"
                      />
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-slate-900 dark:text-white truncate text-[11px]">
                          {setup.displayContract}
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          <span
                            className={`px-1 py-0.2 rounded border text-[8.5px] font-bold ${getHorizonBadgeStyle(
                              setup.horizon ?? 'WEEKLY'
                            )}`}
                          >
                            {getHorizonShortLabel(setup.horizon ?? 'WEEKLY')}
                          </span>
                          <span className="truncate">
                            {setup.strategyName} · {setup.holdingWindow || setup.expiry}
                          </span>
                        </div>
                        <div className="text-[9.5px] font-mono text-slate-400 truncate">
                          {formatIstDateTime(setup.generatedAt)} · Exp {setup.expiry}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono font-bold text-[10px] shrink-0 ${
                        isBuy
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {setup.action}
                    </span>
                  </div>

                  {topReason && (
                    <div className="flex items-center gap-1 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-semibold ${getReasonBadgeStyle(
                          topReason.category
                        )}`}
                      >
                        {renderReasonIcon(topReason.category)}
                        <span className="truncate max-w-[190px]">{topReason.label}</span>
                      </span>
                      {setup.candlestickSignals?.[0] && (
                        <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {setup.candlestickSignals[0].timeframe}: {setup.candlestickSignals[0].pattern}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1 font-mono tabular-nums text-[10.5px]">
                    <div>
                      <span className="text-slate-400 block text-[9.5px]">Entry</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatNativePrice(setup.entryPrice, 'INR')}
                      </span>
                    </div>
                    <div>
                      <span className="text-rose-500 block text-[9.5px]">Min SL (-{setup.riskPct}%)</span>
                      <span className="font-semibold text-rose-600 dark:text-rose-400">
                        {formatNativePrice(setup.stopLossPrice, 'INR')}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-emerald-600 dark:text-emerald-400 block text-[9.5px]">
                        {preferredRatio} (+{rewardPct.toFixed(1)}%)
                      </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {formatNativePrice(targetPx, 'INR')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800/70 text-[10px]">
                    <span className="font-mono text-emerald-700 dark:text-emerald-300 font-semibold">
                      Est {formatINRCompact(maxProfit)}/lot
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onInspectSetupChart(setup)}
                        className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 font-semibold"
                      >
                        Chart
                      </button>
                      <button
                        type="button"
                        onClick={() => onStageOrderTicket(setup)}
                        className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                      >
                        Stage
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenFullDesk}
        className="w-full py-2 px-3 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
      >
        Open All {snapshot?.qualifyingSetupsCount ?? 0} AI Trades &amp; 36-Strategy Desk
      </button>
    </div>
  );
};
