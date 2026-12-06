import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Brain,
  Calendar,
  CandlestickChart as CandleIcon,
  Check,
  ChevronRight,
  Cloud,
  FileText,
  FlaskConical,
  Globe,
  Layers,
  Lock,
  Menu,
  Moon,
  Newspaper,
  Orbit,
  Plus,
  RefreshCw,
  Rocket,
  Scale,
  Search,
  Shield,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { AiTradeDeskView, OverviewAiTradeColumn } from './components/AiTradeDeskView';
import { BacktesterView } from './components/BacktesterView';
import { BullBearSentimentMeter } from './components/BullBearSentimentMeter';
import { CandlestickChart } from './components/CandlestickChart';
import { EquityCurveChart } from './components/EquityCurveChart';
import { FiiDiiAnalyticsView, OverviewFiiDiiStrip } from './components/FiiDiiAnalyticsView';
import { GlobalMarketsHolidayView } from './components/GlobalMarketsHolidayView';
import { IpoDetailModal } from './components/IpoDetailModal';
import { IpoWatchView, OverviewIpoColumns } from './components/IpoWatchView';
import { LiquidityConvergenceView } from './components/LiquidityConvergenceView';
import { NewsSentimentView } from './components/NewsSentimentView';
import { OptionChainDesk } from './components/OptionChainDesk';
import { ReportsAndAlertsView } from './components/ReportsAndAlertsView';
import { SebiComplianceView } from './components/SebiComplianceView';
import { SecurityVaultView } from './components/SecurityVaultView';
import {
  BASE_EXCHANGE_HOLIDAYS,
  EXCHANGE_SCHEDULES,
  getExchangeSessionStatus,
} from './shared/marketCalendar';
import {
  computeBlackScholesPrice,
  CURRENCIES,
  formatCurrencyValue,
  formatNativePrice,
  formatPointDiff,
  getFuturesSymbol,
  getOptionStrikeStep,
  INITIAL_INSTRUMENTS,
  isNonTradableSpotIndex,
  toUSD,
} from './shared/quantEngine';
import {
  evaluateSebiOrderCompliance,
  type SebiRulesSyncSnapshot,
} from './shared/sebiRules';
import {
  OPTION_PAYOFF_CATEGORIES,
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
} from './shared/optionStrategyDefs';
import { MAIN_BENCHMARK_INDICES_META } from './shared/sebiRules';
import type {
  AiTradeRiskRatio,
  AiTradeScanSnapshot,
  AiTradeSetup,
  AlertRule,
  AlgoStrategy,
  AlgoTradeRecord,
  AssetClass,
  BacktestPoint,
  BacktestTradeMode,
  BrokerageConnection,
  CandleBar,
  CloudSyncState,
  CurrencyCode,
  ExchangeHolidayEntry,
  ExchangeSessionStatus,
  ExecutionFill,
  FiiDiiSnapshot,
  GlobalMarketsCalendarSnapshot,
  InstitutionalDeepSnapshot,
  IpoSummaryItem,
  IpoWebFeedSnapshot,
  LiquidityTradePick,
  MarketInstrument,
  NewsArticle,
  OptionChainSnapshot,
  OptionPayoffStrategyId,
  PositionRecord,
  SelectedOptionContract,
  StrategyType,
  Timeframe,
  TriggeredNotification,
} from './shared/types';

type ActiveTab =
  | 'OVERVIEW'
  | 'AI_TRADES'
  | 'CHARTS_FNO'
  | 'IPO_WATCH'
  | 'LIQUIDITY'
  | 'FII_DII'
  | 'BACKTESTER'
  | 'NEWS_AI'
  | 'SEBI_RULES'
  | 'REPORTS_VAULT'
  | 'MARKETS'
  | 'FULLSCREEN_CHART';
type WatchlistFilter = 'ALL' | 'STARRED' | AssetClass;
type FullScreenChartTarget =
  | { kind: 'MARKET_CHART' }
  | { kind: 'EQUITY_CURVE'; title: string; points: BacktestPoint[] };

const AVATAR_URL = '/assets/aistudio/file_000000004a3882118c377b8836a194aa-EDIT_4d0df4ce.jpg';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('OVERVIEW');
  const [reportsSubTab, setReportsSubTab] = useState<'REPORTS' | 'VAULT'>('REPORTS');
  const [fullScreenTarget, setFullScreenTarget] = useState<FullScreenChartTarget>({
    kind: 'MARKET_CHART',
  });
  const returnTabRef = useRef<Exclude<ActiveTab, 'FULLSCREEN_CHART'>>('OVERVIEW');
  const [preferredBacktestStrategy, setPreferredBacktestStrategy] =
    useState<OptionPayoffStrategyId | null>(null);

  const [instruments, setInstruments] = useState<MarketInstrument[]>(INITIAL_INSTRUMENTS);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('NIFTY50');
  const [selectedOption, setSelectedOption] = useState<SelectedOptionContract | null>(null);
  const [optionInstrument, setOptionInstrument] = useState<MarketInstrument | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [candles, setCandles] = useState<CandleBar[]>([]);
  const [candlesLoading, setCandlesLoading] = useState(false);
  const [syncingMarket, setSyncingMarket] = useState(false);
  const overviewChartRef = useRef<HTMLDivElement | null>(null);
  const fnoChartRef = useRef<HTMLDivElement | null>(null);
  const candlesOwnerRef = useRef<{ symbol: string; timeframe: Timeframe }>({
    symbol: 'NIFTY50',
    timeframe: '15m',
  });

  const [strategies, setStrategies] = useState<AlgoStrategy[]>([]);
  const [algoTrades, setAlgoTrades] = useState<AlgoTradeRecord[]>([]);
  const [inspectedTrade, setInspectedTrade] = useState<AlgoTradeRecord | null>(null);
  const [latestAlgoBanner, setLatestAlgoBanner] = useState<{
    event: 'OPENED' | 'CLOSED';
    trade: AlgoTradeRecord;
  } | null>(null);
  const [algoTradeFilter, setAlgoTradeFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');
  const [fills, setFills] = useState<ExecutionFill[]>([]);
  const [positions, setPositions] = useState<PositionRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertRule[]>([]);
  const [notifications, setNotifications] = useState<TriggeredNotification[]>([]);
  const [news, setNews] = useState<NewsArticle[]>([]);

  const [syncState, setSyncState] = useState<CloudSyncState>({
    watchlist: [
      'NIFTY50',
      'BANKNIFTY',
      'FINNIFTY',
      'MIDCPNIFTY',
      'SENSEX',
      'BANKEX',
      'RELIANCE',
      'TCS',
      'HDFCBANK',
      'MCXGOLD',
      'MCXSILVER',
    ],
    currency: 'INR',
    theme: 'dark',
    layoutPreset: 'EXECUTION_DESK',
    visibleWidgets: {
      kpiStrip: true,
      strategyEngine: true,
      orderTicket: true,
      positionsPanel: true,
      executionTape: true,
    },
    lastSyncedAt: new Date().toISOString(),
  });

  const [holidays, setHolidays] = useState<ExchangeHolidayEntry[]>(BASE_EXCHANGE_HOLIDAYS);
  const [marketsSnapshot, setMarketsSnapshot] = useState<GlobalMarketsCalendarSnapshot | null>(null);
  const [syncingHolidays, setSyncingHolidays] = useState(false);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [ipoFeed, setIpoFeed] = useState<IpoWebFeedSnapshot | null>(null);
  const [ipoLoading, setIpoLoading] = useState(false);
  const [selectedIpo, setSelectedIpo] = useState<IpoSummaryItem | null>(null);
  const [fiiDiiSnapshot, setFiiDiiSnapshot] = useState<FiiDiiSnapshot | null>(null);
  const [fiiDiiLoading, setFiiDiiLoading] = useState(false);
  const [deepFiiDiiSnapshot, setDeepFiiDiiSnapshot] =
    useState<InstitutionalDeepSnapshot | null>(null);
  const [deepFiiDiiLoading, setDeepFiiDiiLoading] = useState(false);
  const [aiTradeSnapshot, setAiTradeSnapshot] = useState<AiTradeScanSnapshot | null>(null);
  const [aiTradeLoading, setAiTradeLoading] = useState(false);
  const [aiMinMovePct, setAiMinMovePct] = useState<number>(0.7);
  const [aiPreferredRatio, setAiPreferredRatio] = useState<AiTradeRiskRatio>('1:2');
  const [stagedAiSetup, setStagedAiSetup] = useState<AiTradeSetup | null>(null);
  const [sebiSnapshot, setSebiSnapshot] = useState<SebiRulesSyncSnapshot | null>(null);
  const [sebiLoading, setSebiLoading] = useState(false);

  // In-memory Bearer token (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [brokerConnections, setBrokerConnections] = useState<BrokerageConnection[]>([]);
  const [selectedBrokerConnId, setSelectedBrokerConnId] = useState<string>('');
  const [confirmLiveBrokerOrder, setConfirmLiveBrokerOrder] = useState(false);

  // Watchlist & UI Controls
  const [watchlistFilter, setWatchlistFilter] = useState<WatchlistFilter>('ALL');
  const [marketSearch, setMarketSearch] = useState('');
  const [mobileMarketsOpen, setMobileMarketsOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [streamConnected, setStreamConnected] = useState(false);

  // Quick Order Ticket State
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [ticketExecMode, setTicketExecMode] = useState<'SPOT_FUTURES' | 'OPTION_CE' | 'OPTION_PE'>(
    'SPOT_FUTURES'
  );
  const [ticketStrike, setTicketStrike] = useState<number | ''>('');
  const [ticketOptionChain, setTicketOptionChain] = useState<OptionChainSnapshot | null>(null);
  const [orderQty, setOrderQty] = useState('5');
  const [limitPrice, setLimitPrice] = useState('');
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  // New Strategy Modal State
  const [newStratName, setNewStratName] = useState('');
  const [newStratSymbol, setNewStratSymbol] = useState('NIFTY50');
  const [newStratType, setNewStratType] = useState<StrategyType>('PROFIT_LOCK_TRAILING');
  const [newStratTradeMode, setNewStratTradeMode] =
    useState<BacktestTradeMode>('OPTIONS_AUTO_CE_PE');
  const [newStratPayoffStrategy, setNewStratPayoffStrategy] =
    useState<OptionPayoffStrategyId | null>(null);
  const [newStratStrike, setNewStratStrike] = useState<number | null>(null);
  const [modalOptionChain, setModalOptionChain] = useState<OptionChainSnapshot | null>(null);
  const [newStratSize, setNewStratSize] = useState('25');
  const [newStratSL, setNewStratSL] = useState('0.7');
  const [newStratTP, setNewStratTP] = useState('2.4');
  const [newStratTrail, setNewStratTrail] = useState('0.4');

  const selectedInstrument = useMemo(
    () => instruments.find((i) => i.symbol === selectedSymbol) || instruments[0],
    [instruments, selectedSymbol]
  );

  // Sync live option strikes when active symbol changes
  useEffect(() => {
    let cancelled = false;
    setTicketStrike('');
    setOrderError(null);
    fetch(`/api/market/options?symbol=${encodeURIComponent(selectedInstrument.symbol)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OptionChainSnapshot | null) => {
        if (!cancelled && data && Array.isArray(data.rows)) {
          setTicketOptionChain(data);
        }
      })
      .catch(() => {
        if (!cancelled) setTicketOptionChain(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedInstrument.symbol]);

  // Sync live option strikes for Deploy Strategy Modal instrument
  useEffect(() => {
    if (!quickModalOpen) return;
    let cancelled = false;
    setNewStratStrike(null);
    fetch(`/api/market/options?symbol=${encodeURIComponent(newStratSymbol)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OptionChainSnapshot | null) => {
        if (!cancelled && data && Array.isArray(data.rows)) {
          setModalOptionChain(data);
        }
      })
      .catch(() => {
        if (!cancelled) setModalOptionChain(null);
      });
    return () => {
      cancelled = true;
    };
  }, [quickModalOpen, newStratSymbol]);

  const buildStrikeLadder = useCallback(
    (inst: MarketInstrument, chain: OptionChainSnapshot | null) => {
      const step = getOptionStrikeStep(inst);
      const decimals = step < 0.02 ? 4 : step % 1 !== 0 ? 2 : 0;
      const roundK = (v: number) => Number(v.toFixed(decimals));
      const sigma = Math.max(0.08, inst.volatility || 0.16);
      const T = 5 / 365;
      const spot = inst.price || 100;
      const atm = roundK(Math.round(spot / step) * step);
      const map = new Map<
        number,
        {
          strike: number;
          isATM: boolean;
          callLtp: number;
          putLtp: number;
          callContract: string;
          putContract: string;
          iv: number;
          callOi: number;
          putOi: number;
          callVol: number;
          putVol: number;
        }
      >();

      if (chain && chain.underlying === inst.symbol) {
        for (const r of chain.rows) {
          map.set(r.strike, {
            strike: r.strike,
            isATM: r.isATM,
            callLtp: r.call.ltp,
            putLtp: r.put.ltp,
            callContract: r.call.contractSymbol,
            putContract: r.put.contractSymbol,
            iv: r.call.iv,
            callOi: r.call.oi,
            putOi: r.put.oi,
            callVol: r.call.volume,
            putVol: r.put.volume,
          });
        }
      }

      for (let off = -15; off <= 15; off++) {
        const k = Math.max(step, roundK(atm + off * step));
        if (!map.has(k)) {
          const ceLtp = Number(computeBlackScholesPrice(spot, k, T, sigma, true).toFixed(2));
          const peLtp = Number(computeBlackScholesPrice(spot, k, T, sigma, false).toFixed(2));
          map.set(k, {
            strike: k,
            isATM: k === atm,
            callLtp: ceLtp,
            putLtp: peLtp,
            callContract: `${inst.symbol}_${k}_CE`,
            putContract: `${inst.symbol}_${k}_PE`,
            iv: Number((sigma * 100).toFixed(1)),
            callOi: 0,
            putOi: 0,
            callVol: 0,
            putVol: 0,
          });
        }
      }

      return Array.from(map.values()).sort((a, b) => a.strike - b.strike);
    },
    []
  );

  const ticketStrikeRows = useMemo(
    () => buildStrikeLadder(selectedInstrument, ticketOptionChain),
    [buildStrikeLadder, selectedInstrument, ticketOptionChain]
  );

  const activeTicketStrikeRow = useMemo(() => {
    if (ticketStrikeRows.length === 0) return null;
    if (ticketStrike !== '') {
      const exact = ticketStrikeRows.find((r) => r.strike === Number(ticketStrike));
      if (exact) return exact;
    }
    return ticketStrikeRows.find((r) => r.isATM) ?? ticketStrikeRows[Math.floor(ticketStrikeRows.length / 2)];
  }, [ticketStrikeRows, ticketStrike]);

  const modalStratInst = useMemo(
    () => instruments.find((i) => i.symbol === newStratSymbol) || instruments[0],
    [instruments, newStratSymbol]
  );

  const modalStrikeRows = useMemo(
    () => buildStrikeLadder(modalStratInst, modalOptionChain),
    [buildStrikeLadder, modalStratInst, modalOptionChain]
  );

  const activeChartInstrument = useMemo<MarketInstrument>(() => {
    if (
      selectedOption &&
      optionInstrument &&
      optionInstrument.symbol === selectedOption.contractSymbol
    ) {
      return {
        ...optionInstrument,
        marketStatus: selectedInstrument.marketStatus ?? optionInstrument.marketStatus,
      };
    }
    if (selectedOption) {
      return {
        symbol: selectedOption.contractSymbol,
        name: `${selectedOption.underlying} ${selectedOption.strike} ${selectedOption.optionType} · Exp ${selectedOption.expiry}`,
        assetClass: 'FNO',
        derivativeSegment: selectedInstrument.derivativeSegment,
        exchange:
          selectedInstrument.exchange === 'MCX'
            ? 'MCX'
            : selectedInstrument.exchange === 'NSE-CDS'
            ? 'NSE-CDS'
            : selectedInstrument.exchange === 'BSE'
            ? 'BSE'
            : 'NFO',
        nativeCurrency: 'INR',
        basePrice: selectedOption.ltp,
        price: selectedOption.ltp,
        prevClose: selectedOption.ltp,
        change: 0,
        changePct: 0,
        high: selectedOption.ltp,
        low: selectedOption.ltp,
        volume: selectedOption.volume,
        lotSize: selectedOption.lotSize,
        volatility: Math.max(0.04, selectedOption.iv / 100),
        hasOptions: true,
        marketStatus: selectedInstrument.marketStatus,
        lastMarketTimestamp: selectedInstrument.lastMarketTimestamp,
      };
    }
    return selectedInstrument;
  }, [selectedOption, optionInstrument, selectedInstrument]);

  const selectBaseInstrument = useCallback((sym: string) => {
    setSelectedSymbol(sym);
    setSelectedOption(null);
    setOptionInstrument(null);
    setOrderError(null);
    setInspectedTrade((prev) => (prev && prev.symbol === sym ? prev : null));
  }, []);

  const clearSelectedOption = useCallback(() => {
    setSelectedOption(null);
    setOptionInstrument(null);
  }, []);

  const openMarketChartFullScreen = useCallback(() => {
    setActiveTab((curr) => {
      if (curr !== 'FULLSCREEN_CHART') returnTabRef.current = curr;
      return 'FULLSCREEN_CHART';
    });
    setFullScreenTarget({ kind: 'MARKET_CHART' });
    if (typeof window !== 'undefined' && window.location.hash !== '#chart-fullscreen') {
      try {
        window.history.pushState({ fullScreenChart: true }, '', '#chart-fullscreen');
      } catch {
        // ignore sandbox history restriction
      }
    }
  }, []);

  const openEquityChartFullScreen = useCallback((points: BacktestPoint[], title: string) => {
    setActiveTab((curr) => {
      if (curr !== 'FULLSCREEN_CHART') returnTabRef.current = curr;
      return 'FULLSCREEN_CHART';
    });
    setFullScreenTarget({ kind: 'EQUITY_CURVE', points, title });
    if (typeof window !== 'undefined' && window.location.hash !== '#chart-fullscreen') {
      try {
        window.history.pushState({ fullScreenChart: true }, '', '#chart-fullscreen');
      } catch {
        // ignore sandbox history restriction
      }
    }
  }, []);

  const exitFullScreen = useCallback(() => {
    setActiveTab(returnTabRef.current || 'OVERVIEW');
    if (typeof window !== 'undefined' && window.location.hash === '#chart-fullscreen') {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'FULLSCREEN_CHART') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitFullScreen();
    };
    const onPopState = () => {
      setActiveTab(returnTabRef.current || 'OVERVIEW');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
    };
  }, [activeTab, exitFullScreen]);

  const handleSelectOptionContract = useCallback((opt: SelectedOptionContract) => {
    setSelectedSymbol(opt.underlying);
    setSelectedOption(opt);
    setOptionInstrument(null);
    setInspectedTrade(null);
    setTimeout(() => {
      fnoChartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  }, []);

  const inspectAlgoTradeOnChart = useCallback((trade: AlgoTradeRecord) => {
    setSelectedOption(null);
    setOptionInstrument(null);
    setSelectedSymbol(trade.symbol);
    setInspectedTrade(trade);
    setActiveTab('OVERVIEW');
    setTimeout(() => {
      overviewChartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  }, []);

  const inspectFillOnChart = useCallback(
    (fill: ExecutionFill) => {
      if (fill.tradeId) {
        const matched = algoTrades.find((t) => t.id === fill.tradeId);
        if (matched) {
          inspectAlgoTradeOnChart(matched);
          return;
        }
      }
      const baseSym = fill.symbol.split(' ')[0];
      const inst = instruments.find((i) => i.symbol === baseSym);
      if (!inst) return;
      const side: 'LONG' | 'SHORT' = fill.side === 'BUY' ? 'LONG' : 'SHORT';
      const entryPx = fill.entryPrice ?? fill.fillPrice;
      const isClosed = Boolean(fill.exitTime || (fill.exitReason && fill.exitReason !== 'ONGOING'));
      const slPx =
        fill.stopLossPrice ??
        Number((entryPx * (side === 'LONG' ? 0.992 : 1.008)).toFixed(entryPx < 10 ? 4 : 2));
      const tpPx =
        fill.takeProfitPrice ??
        Number((entryPx * (side === 'LONG' ? 1.02 : 0.98)).toFixed(entryPx < 10 ? 4 : 2));
      const synthetic: AlgoTradeRecord = {
        id: fill.tradeId || fill.id,
        strategyId: fill.strategyId,
        strategyName: fill.strategyName,
        symbol: inst.symbol,
        assetClass: inst.assetClass,
        side,
        status: isClosed ? 'CLOSED' : 'OPEN',
        quantity: fill.quantity,
        nativeCurrency: fill.nativeCurrency,
        entryTime: fill.entryTime || fill.timestamp,
        entryPrice: entryPx,
        currentPrice: inst.price,
        exitTime: isClosed ? fill.exitTime || fill.timestamp : null,
        exitPrice: isClosed ? fill.exitPrice ?? fill.fillPrice : null,
        stopLossPrice: slPx,
        takeProfitPrice: tpPx,
        trailingStopPrice: slPx,
        stopLossHit: Boolean(fill.stopLossHit),
        exitReason: fill.exitReason || (isClosed ? 'SIGNAL_EXIT' : 'ONGOING'),
        realizedPnlUSD: fill.realizedPnlUSD,
        unrealizedPnlUSD: 0,
        unrealizedPnlPct: 0,
        demandZone: {
          low: Number((entryPx * 0.992).toFixed(entryPx < 10 ? 4 : 2)),
          high: Number((entryPx * 0.998).toFixed(entryPx < 10 ? 4 : 2)),
        },
        supplyZone: {
          low: Number((entryPx * 1.012).toFixed(entryPx < 10 ? 4 : 2)),
          high: Number((entryPx * 1.02).toFixed(entryPx < 10 ? 4 : 2)),
        },
      };
      inspectAlgoTradeOnChart(synthetic);
    },
    [algoTrades, instruments, inspectAlgoTradeOnChart]
  );

  const plotInstitutionalZonesOnChart = useCallback(
    (payload: {
      symbol: string;
      label: string;
      spotPrice: number;
      demandZone: { low: number; high: number };
      supplyZone: { low: number; high: number };
    }) => {
      const inst = instruments.find((i) => i.symbol === payload.symbol);
      if (!inst) return;
      const entry = payload.spotPrice > 0 ? payload.spotPrice : inst.price;
      const synthetic: AlgoTradeRecord = {
        id: `inst-zone-${payload.symbol}-${Date.now()}`,
        strategyId: 'INSTITUTIONAL_SD_ZONES',
        strategyName: payload.label,
        symbol: inst.symbol,
        assetClass: inst.assetClass,
        side: 'LONG',
        status: 'OPEN',
        quantity: inst.lotSize || 1,
        nativeCurrency: inst.nativeCurrency,
        entryTime: new Date().toISOString(),
        entryPrice: Number(entry.toFixed(2)),
        currentPrice: inst.price,
        exitTime: null,
        exitPrice: null,
        stopLossPrice: Number(payload.demandZone.low.toFixed(2)),
        takeProfitPrice: Number(payload.supplyZone.high.toFixed(2)),
        trailingStopPrice: Number(payload.demandZone.high.toFixed(2)),
        stopLossHit: false,
        exitReason: 'ONGOING',
        realizedPnlUSD: 0,
        unrealizedPnlUSD: 0,
        unrealizedPnlPct: 0,
        demandZone: payload.demandZone,
        supplyZone: payload.supplyZone,
      };
      inspectAlgoTradeOnChart(synthetic);
    },
    [instruments, inspectAlgoTradeOnChart]
  );

  const inspectLiquidityOrderBlock = useCallback(
    async (pick: LiquidityTradePick) => {
      let targetInst = instruments.find((i) => i.symbol === pick.symbol);
      if (!targetInst) {
        try {
          const res = await fetch('/api/market/register-instrument', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              symbol: pick.symbol,
              name: pick.name,
              exchange: pick.exchange,
              price: pick.price,
              prevClose: pick.prevClose,
              sector: pick.sector,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { instrument?: MarketInstrument };
            if (data.instrument) {
              targetInst = data.instrument;
              setInstruments((prev) =>
                prev.some((x) => x.symbol === data.instrument!.symbol)
                  ? prev
                  : [...prev, data.instrument!]
              );
            }
          }
        } catch {
          // ignore and fallback
        }
      }

      const instSymbol = targetInst?.symbol || pick.symbol;
      const isBull = pick.direction === 'BULLISH';
      const bandWidth = Math.max(0.01, Math.abs(pick.zoneHigh - pick.zoneLow));
      const demandZone = isBull
        ? { low: pick.zoneLow, high: pick.zoneHigh }
        : { low: pick.s1, high: Number((pick.s1 + bandWidth).toFixed(2)) };
      const supplyZone = isBull
        ? { low: pick.r1, high: pick.r2 }
        : { low: pick.zoneLow, high: pick.zoneHigh };

      const synthetic: AlgoTradeRecord = {
        id: `liq-ob-${instSymbol}-${Date.now()}`,
        strategyId: 'LIQUIDITY_ORDER_BLOCK',
        strategyName: `${pick.sector} ${pick.buildupLabel} · Score ${pick.score}`,
        symbol: instSymbol,
        assetClass: targetInst?.assetClass || 'STOCKS',
        side: isBull ? 'LONG' : 'SHORT',
        status: 'OPEN',
        quantity: targetInst?.lotSize || 1,
        nativeCurrency: 'INR',
        entryTime: new Date().toISOString(),
        entryPrice: pick.obPrice,
        currentPrice: pick.price,
        exitTime: null,
        exitPrice: null,
        stopLossPrice: isBull ? pick.zoneLow : pick.zoneHigh,
        takeProfitPrice: isBull ? pick.r1 : pick.s1,
        trailingStopPrice: pick.obPrice,
        stopLossHit: false,
        exitReason: 'ONGOING',
        realizedPnlUSD: 0,
        unrealizedPnlUSD: 0,
        unrealizedPnlPct: 0,
        demandZone,
        supplyZone,
      };
      inspectAlgoTradeOnChart(synthetic);
    },
    [instruments, inspectAlgoTradeOnChart]
  );

  const liveInspectedTrade = useMemo(() => {
    if (!inspectedTrade) return null;
    return algoTrades.find((t) => t.id === inspectedTrade.id) ?? inspectedTrade;
  }, [inspectedTrade, algoTrades]);

  // Keep HTML root .dark class synced with theme
  useEffect(() => {
    const root = document.documentElement;
    if (syncState.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [syncState.theme]);

  // 1-second real-time clock for global exchange AM/PM open & close states
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const sessionByExchange = useMemo(() => {
    const map = new Map<string, ExchangeSessionStatus>();
    for (const sched of EXCHANGE_SCHEDULES) {
      map.set(sched.exchange, getExchangeSessionStatus(sched.exchange, nowTick, holidays));
    }
    return map;
  }, [nowTick, holidays]);

  const globalMarketSessions = useMemo(
    () => Array.from(sessionByExchange.values()),
    [sessionByExchange]
  );

  const selectedExchangeSession = useMemo(
    () =>
      sessionByExchange.get(selectedInstrument.exchange.toUpperCase()) ||
      getExchangeSessionStatus(selectedInstrument.exchange, nowTick, holidays),
    [sessionByExchange, selectedInstrument.exchange, nowTick, holidays]
  );

  const openMarketCount = useMemo(
    () => globalMarketSessions.filter((s) => s.isOpen).length,
    [globalMarketSessions]
  );
  const closedMarketCount = globalMarketSessions.length - openMarketCount;

  const activeHolidaysToday = useMemo(() => {
    const map = new Map<string, { country: string; name: string; exchanges: string[] }>();
    for (const sess of globalMarketSessions) {
      if (!sess.activeHoliday || sess.activeHoliday.marketAction === 'OPEN_REGULAR') continue;
      const key = `${sess.countryCode}|${sess.activeHoliday.name}`;
      const existing = map.get(key);
      if (existing) {
        if (!existing.exchanges.includes(sess.exchange)) existing.exchanges.push(sess.exchange);
      } else {
        map.set(key, {
          country: sess.country,
          name: sess.activeHoliday.name,
          exchanges: [sess.exchange],
        });
      }
    }
    return Array.from(map.values());
  }, [globalMarketSessions]);

  const loadIpoFeed = useCallback(async (refresh = false) => {
    setIpoLoading(true);
    try {
      const res = await fetch(`/api/ipo/feed${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as IpoWebFeedSnapshot;
      setIpoFeed(data);
    } catch {
      // ignore transient network failure
    } finally {
      setIpoLoading(false);
    }
  }, []);

  const loadFiiDii = useCallback(async (refresh = false) => {
    setFiiDiiLoading(true);
    try {
      const res = await fetch(`/api/fii-dii${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as FiiDiiSnapshot;
      setFiiDiiSnapshot(data);
    } catch {
      // ignore transient network failure
    } finally {
      setFiiDiiLoading(false);
    }
  }, []);

  const loadDeepFiiDii = useCallback(async (refresh = false) => {
    setDeepFiiDiiLoading(true);
    try {
      const res = await fetch(`/api/fii-dii/deep${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as InstitutionalDeepSnapshot;
      setDeepFiiDiiSnapshot(data);
    } catch {
      // ignore transient network failure
    } finally {
      setDeepFiiDiiLoading(false);
    }
  }, []);

  const loadAiTrades = useCallback(
    async (refresh = false, minMove = aiMinMovePct, ratio = aiPreferredRatio) => {
      setAiTradeLoading(true);
      try {
        const res = await fetch(
          `/api/ai-trades?minMovePct=${encodeURIComponent(String(minMove))}&ratio=${encodeURIComponent(
            ratio
          )}${refresh ? '&refresh=1' : ''}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as AiTradeScanSnapshot;
        setAiTradeSnapshot(data);
      } catch {
        // ignore transient network failure
      } finally {
        setAiTradeLoading(false);
      }
    },
    [aiMinMovePct, aiPreferredRatio]
  );

  const loadSebiRules = useCallback(async (refresh = false) => {
    setSebiLoading(true);
    try {
      const res = await fetch(`/api/sebi/rules${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as SebiRulesSyncSnapshot;
      if (data && Array.isArray(data.rules)) {
        setSebiSnapshot(data);
      }
    } catch {
      // fallback gracefully to built-in SEBI rulebook
    } finally {
      setSebiLoading(false);
    }
  }, []);

  // Initial snapshot load
  useEffect(() => {
    const loadSnapshot = async () => {
      try {
        const res = await fetch('/api/terminal/snapshot');
        if (!res.ok) return;
        const data = await res.json();
        const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
          const seen = new Set<string>();
          return items.filter((item) => {
            if (!item?.id || seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
        };
        if (Array.isArray(data.instruments)) setInstruments(data.instruments);
        if (Array.isArray(data.strategies)) setStrategies(dedupeById(data.strategies));
        if (Array.isArray(data.algoTrades)) setAlgoTrades(dedupeById(data.algoTrades));
        if (Array.isArray(data.fills)) setFills(dedupeById(data.fills));
        if (Array.isArray(data.positions)) setPositions(data.positions);
        if (Array.isArray(data.alerts)) setAlerts(dedupeById(data.alerts));
        if (Array.isArray(data.notifications)) setNotifications(dedupeById(data.notifications));
        if (Array.isArray(data.news)) setNews(dedupeById(data.news));
        if (data.sync) setSyncState(data.sync);
        if (data.marketsStatus) {
          const ms = data.marketsStatus as GlobalMarketsCalendarSnapshot;
          setMarketsSnapshot(ms);
          if (Array.isArray(ms.holidays) && ms.holidays.length > 0) {
            setHolidays(ms.holidays);
          }
        }
      } catch {
        // fallback gracefully to initial instruments
      }
    };
    loadSnapshot();
    loadIpoFeed(false);
    loadFiiDii(false);
    loadDeepFiiDii(false);
    loadAiTrades(false, 0.7, '1:2');
    loadSebiRules(false);
  }, [loadIpoFeed, loadFiiDii, loadDeepFiiDii, loadAiTrades, loadSebiRules]);

  // Keep Vault broker connections synced whenever Vault unlock state changes
  useEffect(() => {
    let cancelled = false;
    const loadBrokerConnections = async () => {
      try {
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const sRes = await fetch('/api/security/status', { headers });
        if (!sRes.ok) return;
        const sData = (await sRes.json()) as { unlocked?: boolean };
        if (!sData.unlocked) {
          if (!cancelled) {
            setBrokerConnections([]);
            setSelectedBrokerConnId('');
            setConfirmLiveBrokerOrder(false);
          }
          return;
        }
        const vRes = await fetch('/api/vault/connections', { headers });
        if (!vRes.ok) return;
        const vData = (await vRes.json()) as { connections?: BrokerageConnection[] };
        if (!cancelled && Array.isArray(vData.connections)) {
          setBrokerConnections(vData.connections);
        }
      } catch {
        // ignore transient errors
      }
    };
    loadBrokerConnections();
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  // Load historical candles when spot/futures symbol, option contract, or timeframe changes
  useEffect(() => {
    let cancelled = false;
    const ownerSym = selectedOption ? selectedOption.contractSymbol : selectedSymbol;
    candlesOwnerRef.current = { symbol: ownerSym, timeframe };
    setCandles([]);

    const loadCandles = async () => {
      setCandlesLoading(true);
      try {
        let url = `/api/market/history?symbol=${encodeURIComponent(
          selectedSymbol
        )}&timeframe=${timeframe}&bars=300`;

        if (selectedOption) {
          const params = new URLSearchParams({
            contractSymbol: selectedOption.contractSymbol,
            underlying: selectedOption.underlying,
            strike: String(selectedOption.strike),
            optionType: selectedOption.optionType,
            expiry: selectedOption.expiry,
            days: String(selectedOption.daysToExpiry),
            ltp: String(selectedOption.ltp),
            timeframe,
            bars: '300',
          });
          url = `/api/market/option-contract/history?${params.toString()}`;
        }

        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.candles)) {
          candlesOwnerRef.current = { symbol: ownerSym, timeframe };
          if (selectedOption && data.instrument) {
            setOptionInstrument(data.instrument as MarketInstrument);
          }
          setCandles(data.candles);
        }
      } finally {
        if (!cancelled) setCandlesLoading(false);
      }
    };
    loadCandles();
    return () => {
      cancelled = true;
    };
  }, [selectedSymbol, selectedOption?.contractSymbol, timeframe]);

  // 1-second live price & last-candle sync for active option contract chart
  useEffect(() => {
    if (!selectedOption) return;
    let cancelled = false;
    let inFlight = false;

    const pollOptionQuote = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const params = new URLSearchParams({
          contractSymbol: selectedOption.contractSymbol,
          underlying: selectedOption.underlying,
          strike: String(selectedOption.strike),
          optionType: selectedOption.optionType,
          expiry: selectedOption.expiry,
          days: String(selectedOption.daysToExpiry),
          ltp: String(selectedOption.ltp),
        });
        const res = await fetch(`/api/market/option-contract/quote?${params.toString()}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { instrument?: MarketInstrument };
        if (!cancelled && data.instrument) {
          setOptionInstrument(data.instrument);
          if (
            candlesOwnerRef.current.symbol === selectedOption.contractSymbol &&
            data.instrument.price > 0
          ) {
            const livePrice = data.instrument.price;
            setCandles((prev) => {
              if (prev.length === 0) return prev;
              const copy = [...prev];
              const last = { ...copy[copy.length - 1] };
              last.close = livePrice;
              last.high = Math.max(last.high, livePrice);
              last.low = Math.min(last.low, livePrice);
              copy[copy.length - 1] = last;
              return copy;
            });
          }
        }
      } finally {
        inFlight = false;
      }
    };

    const intervalMs = selectedInstrument.marketStatus === 'OPEN' ? 1000 : 15000;
    const timer = setInterval(pollOptionQuote, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedOption, selectedInstrument.marketStatus]);

  // Live SSE Stream
  const selectedSymbolRef = useRef(selectedSymbol);
  selectedSymbolRef.current = selectedSymbol;
  const selectedOptionRef = useRef(selectedOption);
  selectedOptionRef.current = selectedOption;

  useEffect(() => {
    const es = new EventSource('/api/stream/market');
    es.onopen = () => setStreamConnected(true);
    es.onerror = () => setStreamConnected(false);

    es.addEventListener('tick', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {
          instruments: Partial<MarketInstrument>[];
          positions: PositionRecord[];
          algoTrades?: AlgoTradeRecord[];
        };
        if (Array.isArray(payload.instruments)) {
          const map = new Map(payload.instruments.map((u) => [u.symbol, u]));
          setInstruments((prev) =>
            prev.map((item) => {
              const upd = map.get(item.symbol);
              return upd ? { ...item, ...upd } : item;
            })
          );
          const activeUpd = map.get(selectedSymbolRef.current);
          if (
            !selectedOptionRef.current &&
            activeUpd &&
            activeUpd.marketStatus === 'OPEN' &&
            typeof activeUpd.price === 'number' &&
            candlesOwnerRef.current.symbol === selectedSymbolRef.current
          ) {
            setCandles((prev) => {
              if (prev.length === 0) return prev;
              const copy = [...prev];
              const last = { ...copy[copy.length - 1] };
              last.close = activeUpd.price!;
              last.high = Math.max(last.high, activeUpd.price!);
              last.low = Math.min(last.low, activeUpd.price!);
              copy[copy.length - 1] = last;
              return copy;
            });
          }
        }
        if (Array.isArray(payload.positions)) {
          setPositions(payload.positions);
        }
        if (Array.isArray(payload.algoTrades) && payload.algoTrades.length > 0) {
          const incomingMap = new Map(payload.algoTrades.map((t) => [t.id, t]));
          setAlgoTrades((prev) => {
            const merged = prev.map((existing) => incomingMap.get(existing.id) ?? existing);
            const existingIds = new Set(merged.map((t) => t.id));
            const brandNew = payload.algoTrades!.filter((t) => !existingIds.has(t.id));
            return [...brandNew, ...merged].slice(0, 80);
          });
        }
      } catch {
        // ignore malformed tick
      }
    });

    es.addEventListener('algoTrade', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {
          event: 'OPENED' | 'CLOSED';
          trade: AlgoTradeRecord;
          strategy?: AlgoStrategy;
        };
        if (payload.trade) {
          setAlgoTrades((prev) =>
            [payload.trade, ...prev.filter((t) => t.id !== payload.trade.id)].slice(0, 80)
          );
          setLatestAlgoBanner({ event: payload.event, trade: payload.trade });
        }
        if (payload.strategy) {
          setStrategies((prev) =>
            prev.map((s) => (s.id === payload.strategy!.id ? payload.strategy! : s))
          );
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('fill', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as {
          fill: ExecutionFill;
          strategy?: AlgoStrategy;
        };
        if (payload.fill) {
          setFills((prev) =>
            [payload.fill, ...prev.filter((f) => f.id !== payload.fill.id)].slice(0, 200)
          );
        }
        if (payload.strategy) {
          setStrategies((prev) =>
            prev.map((s) => (s.id === payload.strategy!.id ? payload.strategy! : s))
          );
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('alert', (evt) => {
      try {
        const notif = JSON.parse((evt as MessageEvent).data) as TriggeredNotification;
        setNotifications((prev) =>
          [notif, ...prev.filter((n) => n.id !== notif.id)].slice(0, 50)
        );
        setAlerts((prev) =>
          prev.map((a) =>
            a.symbol === notif.symbol && a.active ? { ...a, active: false, triggeredAt: notif.timestamp } : a
          )
        );
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(notif.title, { body: notif.message });
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('sebiRulesUpdated', (evt) => {
      try {
        const snap = JSON.parse((evt as MessageEvent).data) as SebiRulesSyncSnapshot;
        if (snap && Array.isArray(snap.rules)) {
          setSebiSnapshot(snap);
        }
      } catch {
        // ignore malformed SEBI update event
      }
    });

    return () => {
      es.close();
    };
  }, []);

  const handleSyncMarketQuotes = useCallback(async () => {
    setSyncingMarket(true);
    try {
      const res = await fetch('/api/market/sync', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.instruments)) setInstruments(data.instruments);
        if (Array.isArray(data.positions)) setPositions(data.positions);
        if (data.marketsStatus) {
          const ms = data.marketsStatus as GlobalMarketsCalendarSnapshot;
          setMarketsSnapshot(ms);
          if (Array.isArray(ms.holidays) && ms.holidays.length > 0) {
            setHolidays(ms.holidays);
          }
        }
      }
      const activeOpt = selectedOptionRef.current;
      let histUrl = `/api/market/history?symbol=${encodeURIComponent(
        selectedSymbolRef.current
      )}&timeframe=${timeframe}&bars=300`;
      if (activeOpt) {
        const params = new URLSearchParams({
          contractSymbol: activeOpt.contractSymbol,
          underlying: activeOpt.underlying,
          strike: String(activeOpt.strike),
          optionType: activeOpt.optionType,
          expiry: activeOpt.expiry,
          days: String(activeOpt.daysToExpiry),
          ltp: String(activeOpt.ltp),
          timeframe,
          bars: '300',
        });
        histUrl = `/api/market/option-contract/history?${params.toString()}`;
      }
      const histRes = await fetch(histUrl);
      if (histRes.ok) {
        const histData = await histRes.json();
        if (activeOpt && histData.instrument) setOptionInstrument(histData.instrument);
        if (Array.isArray(histData.candles)) setCandles(histData.candles);
      }
    } finally {
      setSyncingMarket(false);
    }
  }, [timeframe]);

  const handleSyncHolidays = useCallback(async () => {
    setSyncingHolidays(true);
    try {
      const res = await fetch('/api/markets/holidays/sync', { method: 'POST' });
      if (res.ok) {
        const ms = (await res.json()) as GlobalMarketsCalendarSnapshot;
        setMarketsSnapshot(ms);
        if (Array.isArray(ms.holidays) && ms.holidays.length > 0) {
          setHolidays(ms.holidays);
        }
      }
      const snapRes = await fetch('/api/terminal/snapshot');
      if (snapRes.ok) {
        const snap = await snapRes.json();
        if (Array.isArray(snap.instruments)) setInstruments(snap.instruments);
      }
    } finally {
      setSyncingHolidays(false);
    }
  }, []);

  // Cloud Sync Updater
  const handleUpdateSync = useCallback(async (patch: Partial<CloudSyncState>) => {
    setSyncState((prev) => ({ ...prev, ...patch }));
    try {
      const res = await fetch('/api/sync', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const updated = (await res.json()) as CloudSyncState;
        setSyncState(updated);
      }
    } catch {
      // keep optimistic UI state
    }
  }, []);

  const toggleStarSymbol = async (symbol: string) => {
    const exists = syncState.watchlist.includes(symbol);
    const next = exists
      ? syncState.watchlist.filter((s) => s !== symbol)
      : [...syncState.watchlist, symbol];
    await handleUpdateSync({ watchlist: next });
  };

  // Order Placement
  const placeOrder = async (payload: {
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    orderType: ExecutionFill['orderType'];
    customPrice?: number;
    optionTag?: string;
    brokerConnectionId?: string;
    executionConfirmLive?: boolean;
  }): Promise<{ ok: boolean; error?: string; fill?: ExecutionFill }> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data?.error || 'Order rejected by compliance check.' };
    }
    if (data.fill) {
      const createdFill = data.fill as ExecutionFill;
      setFills((prev) =>
        [createdFill, ...prev.filter((f) => f.id !== createdFill.id)].slice(0, 200)
      );
    }
    if (data.positions) {
      setPositions(data.positions);
    }
    return { ok: true, fill: data.fill as ExecutionFill | undefined };
  };

  const selectedBrokerConnection = useMemo(
    () => brokerConnections.find((c) => c.id === selectedBrokerConnId) ?? null,
    [brokerConnections, selectedBrokerConnId]
  );

  const handleQuickOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError(null);
    setOrderFeedback(null);

    if (selectedBrokerConnId) {
      if (!selectedBrokerConnection) {
        setOrderError('Selected broker connection is unavailable. Unlock Vault or switch to Paper Desk.');
        return;
      }
      if (selectedBrokerConnection.environment !== 'LIVE' || !selectedBrokerConnection.sessionActive) {
        setOrderError(
          `${selectedBrokerConnection.broker} requires LIVE mode and an active daily session in Reports & Vault.`
        );
        return;
      }
      if (!confirmLiveBrokerOrder) {
        setOrderError('Check the live real-money order confirmation box before submitting.');
        return;
      }
    }

    const liveRoutingPayload = selectedBrokerConnection
      ? {
          brokerConnectionId: selectedBrokerConnection.id,
          executionConfirmLive: confirmLiveBrokerOrder,
        }
      : {};

    const routeSuffix = selectedBrokerConnection
      ? ` · Routed ${selectedBrokerConnection.broker} LIVE`
      : ' · Paper Desk · Brokerage ₹20.00';

    if (ticketExecMode === 'OPTION_CE' || ticketExecMode === 'OPTION_PE') {
      const optType: 'CE' | 'PE' = ticketExecMode === 'OPTION_CE' ? 'CE' : 'PE';
      const strikeRow = activeTicketStrikeRow;
      if (!strikeRow) {
        setOrderError('Select an option strike price to execute.');
        return;
      }
      const strikeLtp = optType === 'CE' ? strikeRow.callLtp : strikeRow.putLtp;
      const customPrice =
        orderType === 'LIMIT' && limitPrice && Number(limitPrice) > 0
          ? Number(limitPrice)
          : strikeLtp;
      const lotSize = Math.max(1, selectedInstrument.lotSize || 1);
      const rawQty = Math.max(1, Number(orderQty) || lotSize);
      const expiryLabel = ticketOptionChain?.expiry || 'CURRENT';
      const outcome = await placeOrder({
        symbol: selectedInstrument.symbol,
        side: orderSide,
        quantity: rawQty,
        orderType: ticketExecMode,
        customPrice,
        optionTag: `${strikeRow.strike} ${optType} (${expiryLabel})`,
        ...liveRoutingPayload,
      });
      if (!outcome.ok) {
        setOrderError(outcome.error || 'Option order rejected.');
        return;
      }
      if (selectedBrokerConnection) setConfirmLiveBrokerOrder(false);
      setOrderFeedback(
        `${orderSide} ${rawQty} ${selectedInstrument.symbol} ${strikeRow.strike} ${optType} filled @ ${formatNativePrice(
          customPrice,
          selectedInstrument.nativeCurrency
        )}${routeSuffix}`
      );
      setTimeout(() => setOrderFeedback(null), 4500);
      return;
    }

    if (isNonTradableSpotIndex(selectedInstrument)) {
      const futSym = getFuturesSymbol(selectedInstrument.symbol);
      setOrderError(
        `SEBI Rule: Spot index ${selectedInstrument.symbol} is a non-tradable main benchmark. Select Call (CE) / Put (PE) Strike above or switch to ${futSym} Futures.`
      );
      return;
    }

    const qty = Math.max(1, Number(orderQty) || 1);
    const customPrice = orderType === 'LIMIT' && limitPrice ? Number(limitPrice) : undefined;
    const casCheck = evaluateSebiOrderCompliance({
      instrument: selectedInstrument,
      quantity: qty,
      price: customPrice || selectedInstrument.price,
      isOptionOrder: false,
      orderType,
    });
    if (!casCheck.allowed) {
      setOrderError(casCheck.blockers[0] || 'Blocked by SEBI CAS / Market timing rule.');
      return;
    }

    const outcome = await placeOrder({
      symbol: selectedInstrument.symbol,
      side: orderSide,
      quantity: qty,
      orderType,
      customPrice,
      ...liveRoutingPayload,
    });
    if (!outcome.ok) {
      setOrderError(outcome.error || 'Order rejected.');
      return;
    }
    if (selectedBrokerConnection) setConfirmLiveBrokerOrder(false);
    setOrderFeedback(
      `${orderSide} ${qty} ${selectedInstrument.symbol} filled @ ${formatNativePrice(
        customPrice || selectedInstrument.price,
        selectedInstrument.nativeCurrency
      )}${routeSuffix}`
    );
    setTimeout(() => setOrderFeedback(null), 4000);
  };

  // Strategy Controls
  const toggleStrategyStatus = async (strat: AlgoStrategy) => {
    const nextStatus = strat.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    const res = await fetch(`/api/strategies/${strat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      const updated = (await res.json()) as AlgoStrategy;
      setStrategies((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    }
  };

  const toggleProfitLock = async (strat: AlgoStrategy) => {
    const res = await fetch(`/api/strategies/${strat.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profitLockEnabled: !strat.profitLockEnabled }),
    });
    if (res.ok) {
      const updated = (await res.json()) as AlgoStrategy;
      setStrategies((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    }
  };

  const triggerAlgoTradeNow = async (strat?: AlgoStrategy, overrideSymbol?: string) => {
    const res = await fetch('/api/algo-trades/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        strat
          ? { strategyId: strat.id, symbol: strat.symbol }
          : { symbol: overrideSymbol || selectedSymbol }
      ),
    });
    if (res.ok) {
      const data = (await res.json()) as { trade: AlgoTradeRecord; fill: ExecutionFill };
      if (data.trade) {
        setAlgoTrades((prev) => [data.trade, ...prev.filter((t) => t.id !== data.trade.id)].slice(0, 80));
        setLatestAlgoBanner({ event: 'OPENED', trade: data.trade });
        inspectAlgoTradeOnChart(data.trade);
      }
      if (data.fill) {
        setFills((prev) => [data.fill, ...prev.filter((f) => f.id !== data.fill.id)].slice(0, 200));
      }
    }
  };

  const inspectAiSetupChart = useCallback(
    (setup: AiTradeSetup) => {
      const targetPx = aiPreferredRatio === '1:3' ? setup.target2Price : setup.target1Price;
      const isBuy = setup.action === 'BUY';
      const demandZone = {
        low: Number(Math.min(setup.stopLossPrice, setup.entryPrice, targetPx).toFixed(2)),
        high: Number((isBuy ? setup.entryPrice : targetPx).toFixed(2)),
      };
      const supplyZone = {
        low: Number((isBuy ? setup.entryPrice : setup.stopLossPrice).toFixed(2)),
        high: Number(Math.max(setup.stopLossPrice, setup.entryPrice, targetPx).toFixed(2)),
      };

      if (setup.strike && setup.optionType) {
        const contractSym =
          setup.contractSymbol || `${setup.underlying}_${setup.strike}_${setup.optionType}`;
        setSelectedSymbol(setup.underlying);
        setSelectedOption({
          contractSymbol: contractSym,
          underlying: setup.underlying,
          strike: setup.strike,
          optionType: setup.optionType,
          expiry: setup.expiry,
          daysToExpiry: setup.daysToExpiry,
          ltp: setup.entryPrice,
          exchange: setup.exchange,
          lotSize: setup.lotSize,
          iv: setup.iv,
          oi: 0,
          volume: 0,
        });
        setOptionInstrument(null);
        setInspectedTrade({
          id: setup.id,
          strategyId: 'AI_TRADE_ENGINE',
          strategyName: `AI ${setup.tradeStyle} · ${aiPreferredRatio} R:R`,
          symbol: contractSym,
          assetClass: 'FNO',
          side: isBuy ? 'LONG' : 'SHORT',
          status: 'OPEN',
          quantity: setup.lotSize,
          nativeCurrency: 'INR',
          entryTime: setup.generatedAt,
          entryPrice: setup.entryPrice,
          currentPrice: setup.entryPrice,
          exitTime: null,
          exitPrice: null,
          stopLossPrice: setup.stopLossPrice,
          takeProfitPrice: targetPx,
          trailingStopPrice: setup.stopLossPrice,
          stopLossHit: false,
          exitReason: 'ONGOING',
          realizedPnlUSD: 0,
          unrealizedPnlUSD: 0,
          unrealizedPnlPct: 0,
          demandZone,
          supplyZone,
        });
        setActiveTab('CHARTS_FNO');
        setTimeout(() => {
          fnoChartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);
        return;
      }

      const baseTarget = instruments.some((i) => i.symbol === setup.symbol)
        ? setup.symbol
        : setup.underlying;
      inspectAlgoTradeOnChart({
        id: setup.id,
        strategyId: 'AI_TRADE_ENGINE',
        strategyName: `AI ${setup.tradeStyle} · ${aiPreferredRatio} R:R`,
        symbol: baseTarget,
        assetClass: 'FNO',
        side: isBuy ? 'LONG' : 'SHORT',
        status: 'OPEN',
        quantity: setup.lotSize,
        nativeCurrency: 'INR',
        entryTime: setup.generatedAt,
        entryPrice: setup.entryPrice,
        currentPrice: setup.entryPrice,
        exitTime: null,
        exitPrice: null,
        stopLossPrice: setup.stopLossPrice,
        takeProfitPrice: targetPx,
        trailingStopPrice: setup.stopLossPrice,
        stopLossHit: false,
        exitReason: 'ONGOING',
        realizedPnlUSD: 0,
        unrealizedPnlUSD: 0,
        unrealizedPnlPct: 0,
        demandZone,
        supplyZone,
      });
    },
    [aiPreferredRatio, instruments, inspectAlgoTradeOnChart]
  );

  const stageAiOrderTicket = useCallback(
    (setup: AiTradeSetup) => {
      const baseSym = instruments.some((i) => i.symbol === setup.symbol)
        ? setup.symbol
        : setup.underlying;
      selectBaseInstrument(baseSym);
      setOrderSide(setup.action);
      if (setup.optionType && setup.strike) {
        setTicketExecMode(setup.optionType === 'CE' ? 'OPTION_CE' : 'OPTION_PE');
        setTicketStrike(setup.strike);
      } else {
        setTicketExecMode('SPOT_FUTURES');
      }
      setOrderQty(String(Math.max(1, setup.lotSize)));
      setOrderType('LIMIT');
      setLimitPrice(String(setup.entryPrice));
      setStagedAiSetup(setup);
      setActiveTab('OVERVIEW');
      setOrderFeedback(
        `Staged AI ${setup.tradeStyle}: ${setup.displayContract} · Entry ₹${setup.entryPrice} · Min SL ₹${setup.stopLossPrice} · Target ${aiPreferredRatio} ₹${
          aiPreferredRatio === '1:3' ? setup.target2Price : setup.target1Price
        }`
      );
    },
    [aiPreferredRatio, instruments, selectBaseInstrument]
  );

  const autoEnterAiAlgo = useCallback(
    async (setup: AiTradeSetup) => {
      const targetSym = instruments.some((i) => i.symbol === setup.symbol)
        ? setup.symbol
        : getFuturesSymbol(setup.underlying);
      await triggerAlgoTradeNow(undefined, targetSym);
    },
    [instruments]
  );

  const closeAlgoTradeNow = async (tradeId: string) => {
    const res = await fetch(`/api/algo-trades/${tradeId}/close`, { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { trade: AlgoTradeRecord; fill?: ExecutionFill };
      if (data.trade) {
        setAlgoTrades((prev) => prev.map((t) => (t.id === data.trade.id ? data.trade : t)));
        if (inspectedTrade?.id === data.trade.id) {
          setInspectedTrade(data.trade);
        }
      }
      if (data.fill) {
        setFills((prev) => [data.fill!, ...prev.filter((f) => f.id !== data.fill!.id)].slice(0, 200));
      }
    }
  };

  const handleCreateStrategy = async (payload: {
    name: string;
    symbol: string;
    strategyType: StrategyType;
    timeframe: Timeframe;
    positionSize?: number;
    stopLossPct: number;
    takeProfitPct: number;
    trailingStopPct: number;
    profitLockEnabled: boolean;
    fastPeriod?: number;
    slowPeriod?: number;
    rsiPeriod?: number;
    tradeMode?: BacktestTradeMode;
    selectedStrike?: number | null;
    optionPayoffStrategy?: OptionPayoffStrategyId | null;
  }) => {
    const res = await fetch('/api/strategies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const created = (await res.json()) as AlgoStrategy;
      setStrategies((prev) => [created, ...prev]);
    }
  };

  const handleModalCreateStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    const strikeLabel =
      newStratTradeMode !== 'SPOT_FUTURES' && newStratStrike
        ? ` · Strike ${newStratStrike}`
        : '';
    const payoffLabel =
      newStratTradeMode !== 'SPOT_FUTURES' && newStratPayoffStrategy
        ? ` · ${OPTION_PAYOFF_STRATEGY_MAP[newStratPayoffStrategy]?.name ?? newStratPayoffStrategy}`
        : '';
    await handleCreateStrategy({
      name:
        newStratName.trim() ||
        `${newStratSymbol}${strikeLabel}${payoffLabel} Automated Strategy`,
      symbol: newStratSymbol,
      strategyType: newStratType,
      timeframe: '15m',
      positionSize: Math.max(1, Number(newStratSize) || 1),
      stopLossPct: Number(newStratSL) || 0.7,
      takeProfitPct: Number(newStratTP) || 2.4,
      trailingStopPct: Number(newStratTrail) || 0.4,
      profitLockEnabled: true,
      tradeMode: newStratTradeMode,
      selectedStrike: newStratTradeMode !== 'SPOT_FUTURES' ? newStratStrike : null,
      optionPayoffStrategy: newStratTradeMode !== 'SPOT_FUTURES' ? newStratPayoffStrategy : null,
    });
    setNewStratName('');
    setNewStratStrike(null);
    setNewStratPayoffStrategy(null);
    setQuickModalOpen(false);
  };

  const handleCreateAlert = async (payload: {
    symbol: string;
    condition: AlertRule['condition'];
    threshold: number;
    channel: AlertRule['channel'];
  }) => {
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const created = (await res.json()) as AlertRule;
      setAlerts((prev) => [created, ...prev]);
    }
  };

  const handleDeleteAlert = async (id: string) => {
    const res = await fetch(`/api/alerts/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setAlerts((prev) => prev.filter((a) => a.id !== id));
    }
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await fetch('/api/notifications/read-all', { method: 'POST' });
  };

  // Derived Portfolio & Risk Metrics
  const portfolioStats = useMemo(() => {
    const baseCapitalUSD = 250000;
    const realizedUSD = strategies.reduce((s, st) => s + st.realizedPnlUSD, 0);
    const unrealizedUSD = positions.reduce((s, p) => s + p.unrealizedPnlUSD, 0);
    const netEquityUSD = baseCapitalUSD + realizedUSD + unrealizedUSD;
    const marginUsedUSD = positions.reduce((s, p) => s + p.marginUsedUSD, 0);
    const marginUtilPct = (marginUsedUSD / Math.max(netEquityUSD, 1)) * 100;
    const totalTrades = strategies.reduce((s, st) => s + st.tradesCount, 0);
    const weightedWinRate =
      totalTrades > 0
        ? strategies.reduce((s, st) => s + st.winRate * st.tradesCount, 0) / totalTrades
        : 71.5;
    const var95USD = netEquityUSD * 0.0145;
    const activeCount = strategies.filter((s) => s.status === 'ACTIVE').length;
    return {
      netEquityUSD,
      realizedUSD,
      unrealizedUSD,
      marginUsedUSD,
      marginUtilPct,
      weightedWinRate,
      var95USD,
      activeCount,
    };
  }, [strategies, positions]);

  const filteredWatchlist = useMemo(() => {
    return instruments.filter((inst) => {
      if (watchlistFilter === 'STARRED' && !syncState.watchlist.includes(inst.symbol)) return false;
      if (
        watchlistFilter !== 'ALL' &&
        watchlistFilter !== 'STARRED' &&
        inst.assetClass !== watchlistFilter
      ) {
        return false;
      }
      if (marketSearch.trim()) {
        const q = marketSearch.trim().toLowerCase();
        return (
          inst.symbol.toLowerCase().includes(q) ||
          inst.name.toLowerCase().includes(q) ||
          inst.exchange.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [instruments, watchlistFilter, marketSearch, syncState.watchlist]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const currency = syncState.currency;

  const selectSymbolAndCloseDrawer = (sym: string) => {
    const exists = instruments.some((i) => i.symbol === sym);
    if (exists) selectBaseInstrument(sym);
    setMobileMarketsOpen(false);
  };

  const renderWatchlistSidebar = () => (
    <div className="flex flex-col h-full">
      {/* Trader Profile */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
        {!avatarError ? (
          <img
            src={AVATAR_URL}
            alt="Institutional Multi-Asset Desk"
            referrerPolicy="no-referrer"
            onError={() => setAvatarError(true)}
            className="w-9 h-9 rounded-full object-cover object-top border border-slate-200 dark:border-slate-700 shrink-0"
          />
        ) : (
          <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
            IN
          </div>
        )}
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            Institutional Multi-Asset Desk
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {streamConnected ? 'Streaming Live Feed' : 'Reconnecting Stream'}
          </div>
        </div>
      </div>

      {/* Market Search */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={marketSearch}
            onChange={(e) => setMarketSearch(e.target.value)}
            placeholder="Search NIFTY, stocks, MCX gold..."
            className="w-full pl-8 pr-3 py-1.5 text-xs leading-4 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {(
            [
              ['ALL', 'All'],
              ['STARRED', 'Pinned'],
              ['INDICES', 'Indices'],
              ['STOCKS', 'Stocks'],
              ['COMMODITIES', 'Commodities'],
              ['CURRENCY', 'FX/Curr'],
              ['FNO', 'F&O'],
            ] as [WatchlistFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setWatchlistFilter(id)}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                watchlistFilter === id
                  ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Instruments List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
        {filteredWatchlist.map((inst) => {
          const isSelected = inst.symbol === selectedSymbol;
          const isStarred = syncState.watchlist.includes(inst.symbol);
          const sess = sessionByExchange.get(inst.exchange.toUpperCase());
          const isLiveOpen = sess ? sess.isOpen : inst.marketStatus === 'OPEN';
          const statusLabel = sess ? sess.statusLabel : isLiveOpen ? 'Open' : 'Closed';
          return (
            <div
              key={inst.symbol}
              className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                isSelected
                  ? 'bg-blue-50/80 dark:bg-blue-950/30'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
              onClick={() => selectSymbolAndCloseDrawer(inst.symbol)}
            >
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  aria-label={`Pin ${inst.symbol}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleStarSymbol(inst.symbol);
                  }}
                  className="text-slate-400 hover:text-amber-500 shrink-0"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      isStarred ? 'fill-amber-400 text-amber-400' : ''
                    }`}
                  />
                </button>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {inst.symbol}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {inst.exchange} ·{' '}
                    <span
                      className={
                        isLiveOpen
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : sess?.status === 'HOLIDAY'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {statusLabel}
                    </span>{' '}
                    ·{' '}
                    {isNonTradableSpotIndex(inst)
                      ? 'Main Benchmark (F&O)'
                      : inst.assetClass === 'COMMODITIES'
                      ? 'Cmdty'
                      : inst.assetClass}
                  </div>
                </div>
              </div>

              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {formatNativePrice(inst.price, inst.nativeCurrency)}
                </div>
                <div
                  className={`text-[10.5px] font-medium whitespace-nowrap ${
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
          );
        })}
      </div>
    </div>
  );

  if (activeTab === 'FULLSCREEN_CHART') {
    const isSpotIndex = isNonTradableSpotIndex(activeChartInstrument);
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B111E] dark:text-slate-100">
        <header className="sticky top-0 z-40 px-4 lg:px-6 py-2.5 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={exitFullScreen}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Terminal</span>
            </button>

            {fullScreenTarget.kind === 'MARKET_CHART' ? (
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-display text-base font-bold text-slate-900 dark:text-white whitespace-nowrap">
                  {activeChartInstrument.symbol}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                  {activeChartInstrument.name}
                </span>
                <span className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                  {formatNativePrice(
                    activeChartInstrument.price,
                    activeChartInstrument.nativeCurrency
                  )}
                </span>
                <span
                  className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${
                    (activeChartInstrument.change ?? activeChartInstrument.changePct ?? 0) >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatPointDiff(
                    activeChartInstrument.change,
                    activeChartInstrument.price,
                    activeChartInstrument.prevClose
                  )}{' '}
                  ({(activeChartInstrument.changePct ?? 0) >= 0 ? '+' : ''}
                  {(activeChartInstrument.changePct ?? 0).toFixed(2)}%)
                </span>
                {isSpotIndex && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Main Benchmark · Non-Tradable Spot
                  </span>
                )}
              </div>
            ) : (
              <div className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {fullScreenTarget.title}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {fullScreenTarget.kind === 'MARKET_CHART' && (
              <div className="hidden xl:flex items-center gap-1">
                {MAIN_BENCHMARK_INDICES_META.map((bm) => (
                  <button
                    key={bm.symbol}
                    type="button"
                    onClick={() => selectBaseInstrument(bm.symbol)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                      selectedSymbol === bm.symbol && !selectedOption
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {bm.displayName}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                handleUpdateSync({ theme: syncState.theme === 'dark' ? 'light' : 'dark' })
              }
              className="h-8 px-2.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
            >
              {syncState.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-700" />
              )}
              <span className="hidden sm:inline">
                {syncState.theme === 'dark' ? 'Day' : 'Night'}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 lg:p-5 space-y-4">
          {fullScreenTarget.kind === 'MARKET_CHART' ? (
            <>
              <CandlestickChart
                instrument={activeChartInstrument}
                candles={candles}
                timeframe={timeframe}
                onTimeframeChange={setTimeframe}
                recentFills={fills}
                loading={candlesLoading}
                holidays={holidays}
                onBackToSpot={selectedOption ? clearSelectedOption : undefined}
                spotSymbol={selectedSymbol}
                inspectedTrade={liveInspectedTrade}
                onClearInspectedTrade={() => setInspectedTrade(null)}
                isFullScreen={true}
                onExitFullScreen={exitFullScreen}
                onSwitchToFutures={(futSym) => {
                  if (instruments.some((i) => i.symbol === futSym)) {
                    selectBaseInstrument(futSym);
                  }
                }}
                onOpenOptionChain={() => {
                  returnTabRef.current = 'CHARTS_FNO';
                  setActiveTab('CHARTS_FNO');
                }}
              />
              <BullBearSentimentMeter
                instrument={activeChartInstrument}
                spotSymbol={selectedSymbol}
                onSelectPlaybookStrategy={(strategyId, sym) => {
                  if (instruments.some((i) => i.symbol === sym)) {
                    selectBaseInstrument(sym);
                  }
                  setPreferredBacktestStrategy(strategyId);
                  setActiveTab('BACKTESTER');
                }}
              />
            </>
          ) : (
            <EquityCurveChart
              points={fullScreenTarget.points}
              currency={currency}
              isFullScreen={true}
              onExitFullScreen={exitFullScreen}
            />
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B111E] dark:text-slate-100 pb-16 md:pb-0">
      {/* TOP BAR CONTRACT: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMarketsOpen(true)}
            className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            aria-label="Open markets list"
          >
            <Menu className="w-5 h-5" />
          </button>
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('OVERVIEW');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Infinity
          </a>
        </div>

        {/* Zone 2: Concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-3 lg:gap-4 text-xs lg:text-sm font-medium overflow-x-auto">
          {(
            [
              ['OVERVIEW', 'Overview'],
              ['AI_TRADES', 'AI Trades'],
              ['CHARTS_FNO', 'Charts & F&O'],
              ['LIQUIDITY', 'Liquidity'],
              ['IPO_WATCH', 'IPO Watch'],
              ['FII_DII', 'FII / DII 3D'],
              ['BACKTESTER', 'Backtester'],
              ['NEWS_AI', 'News & AI'],
              ['SEBI_RULES', 'SEBI Rules'],
              ['REPORTS_VAULT', 'Reports & Vault'],
            ] as [ActiveTab, string][]
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === tabId
                  ? 'border-blue-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setQuickModalOpen(true)}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            Deploy Strategy
          </button>
        </div>
      </header>

      {/* Workspace Sub-Toolbar (Currency, Layout Preset, Theme, Sync, Alerts) */}
      <div className="px-4 lg:px-6 py-2.5 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
          <span>Workspace</span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          <span className="font-medium text-slate-900 dark:text-slate-200">
            {activeTab === 'OVERVIEW'
              ? 'Algo Execution Desk'
              : activeTab === 'AI_TRADES'
              ? 'AI Cross-Asset Trade & FII/DII Deep Research Desk'
              : activeTab === 'CHARTS_FNO'
              ? 'Technical Analysis & F&O Chain'
              : activeTab === 'LIQUIDITY'
              ? 'Live Sector Liquidity Stream & Sankey Convergence'
              : activeTab === 'IPO_WATCH'
              ? 'Live Web IPO Watch (2021–2026 Mainboard & SME + GMP)'
              : activeTab === 'FII_DII'
              ? 'Institutional FII / DII 3D Flow Studio'
              : activeTab === 'BACKTESTER'
              ? 'Historical Options & Strategy Backtester'
              : activeTab === 'NEWS_AI'
              ? 'India Market News & Sentiment'
              : activeTab === 'SEBI_RULES'
              ? 'SEBI Active & Upcoming Regulations'
              : activeTab === 'MARKETS'
              ? 'Indian Exchanges & Holiday Calendar'
              : 'Tax Reports & Encrypted Vault'}
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
            {selectedInstrument.symbol}
          </span>
          <span className="text-slate-400">·</span>
          <span
            className={`font-medium ${
              selectedExchangeSession.isOpen
                ? 'text-emerald-600 dark:text-emerald-400'
                : selectedExchangeSession.status === 'HOLIDAY'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {selectedInstrument.exchange} {selectedExchangeSession.statusLabel}
          </span>
          <span className="hidden xl:inline font-mono tabular-nums text-slate-500 dark:text-slate-400">
            ({selectedExchangeSession.todayHoursAMPM}
            {selectedExchangeSession.activeHoliday
              ? ` · ${selectedExchangeSession.activeHoliday.name}`
              : ''}
            )
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'MARKETS' ? 'OVERVIEW' : 'MARKETS')}
            className={`h-8 px-2.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'MARKETS'
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="font-mono tabular-nums">
              India Markets ({openMarketCount} Open · {closedMarketCount} Closed)
            </span>
          </button>

          <button
            type="button"
            onClick={handleSyncMarketQuotes}
            disabled={syncingMarket}
            className="h-8 px-2.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingMarket ? 'animate-spin' : ''}`} />
            <span>{syncingMarket ? 'Syncing Quotes...' : 'Sync Market Data'}</span>
          </button>

          {/* Localized Currency Switcher */}
          <select
            aria-label="Display Currency"
            value={syncState.currency}
            onChange={(e) => handleUpdateSync({ currency: e.target.value as CurrencyCode })}
            className="px-2.5 py-1.5 text-xs font-mono leading-4 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
          >
            {Object.values(CURRENCIES).map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} ({c.symbol})
              </option>
            ))}
          </select>

          {/* Layout Preset Switcher */}
          <select
            aria-label="Layout Preset"
            value={syncState.layoutPreset}
            onChange={(e) => {
              const preset = e.target.value as CloudSyncState['layoutPreset'];
              handleUpdateSync({ layoutPreset: preset });
              if (preset === 'FNO_OPTIONS') setActiveTab('CHARTS_FNO');
              else if (preset === 'EXECUTION_DESK') setActiveTab('OVERVIEW');
            }}
            className="hidden sm:block px-2.5 py-1.5 text-xs leading-4 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
          >
            <option value="EXECUTION_DESK">Layout: Execution Desk</option>
            <option value="TECHNICAL_MATRIX">Layout: Technical Matrix</option>
            <option value="FNO_OPTIONS">Layout: F&O Options</option>
          </select>

          {/* Cloud Sync Trigger */}
          <button
            type="button"
            onClick={() => handleUpdateSync({})}
            className="h-8 px-2.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Cloud className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Sync</span>
          </button>

          {/* Notifications Drawer Toggle */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifDrawerOpen((v) => !v)}
              className="h-8 px-2.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Alerts ({unreadCount})</span>
            </button>

            {notifDrawerOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-40 p-3 space-y-2">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Market & Execution Alerts
                  </span>
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {notifications.length === 0 ? (
                    <div className="py-4 text-xs text-slate-500 text-center">No alerts yet.</div>
                  ) : (
                    notifications.slice(0, 10).map((n) => (
                      <div key={n.id} className="py-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {n.title}
                          </span>
                          {!n.read && (
                            <span className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold">
                              New
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Dark / Light Theme Toggle */}
          <button
            type="button"
            onClick={() =>
              handleUpdateSync({ theme: syncState.theme === 'dark' ? 'light' : 'dark' })
            }
            aria-label="Toggle color theme"
            className="h-8 px-2.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {syncState.theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Day</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-700" />
                <span className="hidden sm:inline">Night</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Terminal Shell */}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Left Market Watchlist Sidebar */}
        <aside className="hidden lg:block w-72 shrink-0 bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">{renderWatchlistSidebar()}</div>
        </aside>

        {/* Mobile Watchlist Slide-over Drawer */}
        {mobileMarketsOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/50"
              onClick={() => setMobileMarketsOpen(false)}
            />
            <div className="relative w-80 max-w-[85vw] bg-white dark:bg-[#0F172A] h-full border-r border-slate-200 dark:border-slate-800 z-10 flex flex-col">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  India Markets
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMarketsOpen(false)}
                  className="p-1.5 text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderWatchlistSidebar()}</div>
            </div>
          </div>
        )}

        {/* Primary Content Viewport */}
        <main className="flex-1 min-w-0 p-4 lg:p-6 space-y-4">
          {activeTab === 'OVERVIEW' && (
            <>
              {/* 4-Column Portfolio & Risk KPI Strip */}
              {syncState.visibleWidgets.kpiStrip && (
                <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Net Portfolio Equity ({currency})
                    </div>
                    <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                      {formatCurrencyValue(portfolioStats.netEquityUSD, currency)}
                    </div>
                    <div
                      className={`text-xs font-mono tabular-nums mt-1 ${
                        portfolioStats.realizedUSD + portfolioStats.unrealizedUSD >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {portfolioStats.realizedUSD + portfolioStats.unrealizedUSD >= 0 ? '+' : ''}
                      {formatCurrencyValue(
                        portfolioStats.realizedUSD + portfolioStats.unrealizedUSD,
                        currency
                      )}{' '}
                      total P&L
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Algo Win Rate & Open P&L
                    </div>
                    <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                      {portfolioStats.weightedWinRate.toFixed(1)}%
                    </div>
                    <div
                      className={`text-xs font-mono tabular-nums mt-1 ${
                        portfolioStats.unrealizedUSD >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      Open MTM {portfolioStats.unrealizedUSD >= 0 ? '+' : ''}
                      {formatCurrencyValue(portfolioStats.unrealizedUSD, currency)}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Value at Risk (95% 1-Day)
                    </div>
                    <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                      {formatCurrencyValue(portfolioStats.var95USD, currency)}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                      Margin Util {portfolioStats.marginUtilPct.toFixed(1)}% ({formatCurrencyValue(portfolioStats.marginUsedUSD, currency)})
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Automated Engines & Risk Guard
                    </div>
                    <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                      {portfolioStats.activeCount} / {strategies.length} Running
                    </div>
                    <div className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                      Trailing Profit-Lock & Daily Circuit Active
                    </div>
                  </div>
                </section>
              )}

              {/* Live Algo Entry / SL Hit Alert Banner */}
              {latestAlgoBanner && (
                <div
                  className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                    latestAlgoBanner.trade.stopLossHit
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-900 dark:text-rose-200'
                      : latestAlgoBanner.event === 'OPENED'
                      ? 'bg-blue-600/15 border-blue-500/40 text-slate-900 dark:text-slate-100'
                      : 'bg-emerald-500/15 border-emerald-500/40 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[11px] text-white ${
                        latestAlgoBanner.trade.stopLossHit
                          ? 'bg-rose-600'
                          : latestAlgoBanner.event === 'OPENED'
                          ? 'bg-blue-600'
                          : 'bg-emerald-600'
                      }`}
                    >
                      {latestAlgoBanner.trade.stopLossHit
                        ? 'STOP LOSS HIT'
                        : latestAlgoBanner.event === 'OPENED'
                        ? 'ALGO STARTED TRADE'
                        : 'ALGO CLOSED TRADE'}
                    </span>
                    <span className="font-semibold">{latestAlgoBanner.trade.strategyName}</span>
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {latestAlgoBanner.trade.symbol} ({latestAlgoBanner.trade.side})
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      Entry {formatNativePrice(latestAlgoBanner.trade.entryPrice, latestAlgoBanner.trade.nativeCurrency)} · SL{' '}
                      {formatNativePrice(latestAlgoBanner.trade.stopLossPrice, latestAlgoBanner.trade.nativeCurrency)}
                      {latestAlgoBanner.trade.exitPrice !== null &&
                        ` · Exit ${formatNativePrice(latestAlgoBanner.trade.exitPrice, latestAlgoBanner.trade.nativeCurrency)}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => inspectAlgoTradeOnChart(latestAlgoBanner.trade)}
                      className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                    >
                      Open Trade Chart
                    </button>
                    <button
                      type="button"
                      onClick={() => setLatestAlgoBanner(null)}
                      aria-label="Dismiss alert"
                      className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Main Indian Benchmark Indices (SEBI Non-Tradable Spot · Primary Charts & F&O Anchors) */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                      Main Benchmark Indices · Chart &amp; F&amp;O Reference
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                      Spot Indices Non-Tradable (Trade via Futures / CE-PE)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('SEBI_RULES')}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>SEBI Active &amp; Upcoming Rules</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
                  {MAIN_BENCHMARK_INDICES_META.map((meta) => {
                    const inst = instruments.find((i) => i.symbol === meta.symbol);
                    const isSelected = selectedSymbol === meta.symbol && !selectedOption;
                    const price = inst?.price ?? 0;
                    const changePct = inst?.changePct ?? 0;
                    return (
                      <div
                        key={meta.symbol}
                        className={`rounded-lg border p-2.5 transition-colors ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectBaseInstrument(meta.symbol)}
                          className="w-full text-left"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                              {meta.displayName}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400">
                              {meta.exchange}
                            </span>
                          </div>
                          <div className="mt-1 font-mono tabular-nums">
                            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {formatNativePrice(price, 'INR')}
                            </div>
                            <div
                              className={`text-[10.5px] font-semibold whitespace-nowrap ${
                                (inst?.change ?? changePct) >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatPointDiff(inst?.change, price, inst?.prevClose)} (
                              {changePct >= 0 ? '+' : ''}
                              {changePct.toFixed(2)}%)
                            </div>
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {meta.expiryCycle === 'WEEKLY_AND_MONTHLY'
                              ? `Wkly (${meta.expiryDay}) + Mthly`
                              : `Mthly Only (${meta.expiryDay})`}
                          </div>
                        </button>
                        <div className="mt-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-1 text-[10px] font-semibold">
                          <button
                            type="button"
                            onClick={() => {
                              selectBaseInstrument(meta.symbol);
                              openMarketChartFullScreen();
                            }}
                            className="flex-1 py-1 rounded bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700"
                          >
                            Full Chart
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (instruments.some((i) => i.symbol === meta.futuresSymbol)) {
                                selectBaseInstrument(meta.futuresSymbol);
                              }
                            }}
                            className="px-1.5 py-1 rounded bg-blue-600/15 text-blue-700 dark:text-blue-300 hover:bg-blue-600/25"
                          >
                            Fut
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectBaseInstrument(meta.symbol);
                              setActiveTab('CHARTS_FNO');
                            }}
                            className="px-1.5 py-1 rounded bg-indigo-600/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/25"
                          >
                            CE/PE
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Primary Chart Anchor */}
              <div ref={overviewChartRef}>
                <CandlestickChart
                  instrument={activeChartInstrument}
                  candles={candles}
                  timeframe={timeframe}
                  onTimeframeChange={setTimeframe}
                  recentFills={fills}
                  loading={candlesLoading}
                  holidays={holidays}
                  onBackToSpot={selectedOption ? clearSelectedOption : undefined}
                  spotSymbol={selectedSymbol}
                  inspectedTrade={liveInspectedTrade}
                  onClearInspectedTrade={() => setInspectedTrade(null)}
                  onOpenFullScreen={openMarketChartFullScreen}
                  onSwitchToFutures={(futSym) => {
                    if (instruments.some((i) => i.symbol === futSym)) {
                      selectBaseInstrument(futSym);
                    }
                  }}
                  onOpenOptionChain={() => setActiveTab('CHARTS_FNO')}
                />
              </div>

              <BullBearSentimentMeter
                instrument={activeChartInstrument}
                spotSymbol={selectedSymbol}
                onSelectPlaybookStrategy={(strategyId, sym) => {
                  if (instruments.some((i) => i.symbol === sym)) {
                    selectBaseInstrument(sym);
                  }
                  setPreferredBacktestStrategy(strategyId);
                  setActiveTab('BACKTESTER');
                }}
              />

              {/* Live Ongoing & Recent Algo Trades (Click Any Trade to Open Chart with Supply/Demand, Entry/Exit & SL) */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Live Ongoing &amp; Recent Algo Trades ({algoTrades.filter((t) => t.status === 'OPEN').length} Ongoing)
                      </h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Click any ongoing or closed trade to inspect its chart, Supply/Demand zones, Entry/Exit timestamps &amp; SL
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                      {(['ALL', 'OPEN', 'CLOSED'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setAlgoTradeFilter(tab)}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                            algoTradeFilter === tab
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {tab === 'ALL'
                            ? `All (${algoTrades.length})`
                            : tab === 'OPEN'
                            ? `Ongoing (${algoTrades.filter((t) => t.status === 'OPEN').length})`
                            : `Closed (${algoTrades.filter((t) => t.status === 'CLOSED').length})`}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => triggerAlgoTradeNow()}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                    >
                      + Enter Algo Trade on {selectedSymbol}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-left font-medium">Status</th>
                        <th className="py-2 px-3 text-left font-medium">Strategy / Symbol</th>
                        <th className="py-2 px-3 text-left font-medium">Side</th>
                        <th className="py-2 px-3 text-left font-medium">Entry Date &amp; Time</th>
                        <th className="py-2 px-3 text-right font-medium">Entry Price</th>
                        <th className="py-2 px-3 text-left font-medium">Exit Date &amp; Time</th>
                        <th className="py-2 px-3 text-right font-medium">Exit / Live</th>
                        <th className="py-2 px-3 text-right font-medium">Stop Loss / Target</th>
                        <th className="py-2 px-3 text-right font-medium">P&amp;L</th>
                        <th className="py-2 px-3 text-right font-medium">Chart / Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                      {algoTrades
                        .filter((t) => algoTradeFilter === 'ALL' || t.status === algoTradeFilter)
                        .slice(0, 20)
                        .map((trade) => {
                          const isSelectedTrade = liveInspectedTrade?.id === trade.id;
                          const pnlUsd =
                            trade.status === 'OPEN' ? trade.unrealizedPnlUSD : trade.realizedPnlUSD;
                          return (
                            <tr
                              key={trade.id}
                              onClick={() => inspectAlgoTradeOnChart(trade)}
                              className={`cursor-pointer transition-colors ${
                                isSelectedTrade
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="py-2.5 px-3 font-sans whitespace-nowrap">
                                {trade.status === 'OPEN' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600/15 text-blue-600 dark:text-blue-400 font-semibold text-[11px]">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                                    ONGOING
                                  </span>
                                ) : trade.stopLossHit ? (
                                  <span className="px-2 py-0.5 rounded bg-rose-600/15 text-rose-600 dark:text-rose-400 font-semibold text-[11px]">
                                    SL HIT
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 font-semibold text-[11px]">
                                    {trade.exitReason.replace(/_/g, ' ')}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-sans">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {trade.symbol}{' '}
                                  <span className="font-mono text-[10px] text-slate-400">
                                    ({trade.quantity} qty)
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                                  {trade.strategyName}
                                </div>
                              </td>
                              <td
                                className={`py-2.5 px-3 font-semibold ${
                                  trade.side === 'LONG'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {trade.side}
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {new Date(trade.entryTime).toLocaleString('en-IN', {
                                  timeZone: 'Asia/Kolkata',
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                  hour12: true,
                                })}
                              </td>
                              <td className="py-2.5 px-3 text-right text-sky-600 dark:text-sky-400 font-semibold">
                                {formatNativePrice(trade.entryPrice, trade.nativeCurrency)}
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {trade.status === 'OPEN'
                                  ? 'Live Active'
                                  : trade.exitTime
                                  ? new Date(trade.exitTime).toLocaleString('en-IN', {
                                      timeZone: 'Asia/Kolkata',
                                      day: '2-digit',
                                      month: 'short',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                      hour12: true,
                                    })
                                  : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-white">
                                {formatNativePrice(
                                  trade.exitPrice ?? trade.currentPrice,
                                  trade.nativeCurrency
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right text-[11px]">
                                <div className="text-rose-600 dark:text-rose-400">
                                  SL {formatNativePrice(trade.stopLossPrice, trade.nativeCurrency)}
                                  {trade.stopLossHit ? ' ✕' : ''}
                                </div>
                                <div className="text-emerald-600 dark:text-emerald-400">
                                  TP {formatNativePrice(trade.takeProfitPrice, trade.nativeCurrency)}
                                </div>
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-semibold ${
                                  pnlUsd >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {pnlUsd >= 0 ? '+' : ''}
                                {formatCurrencyValue(pnlUsd, currency)}
                              </td>
                              <td
                                className="py-2.5 px-3 text-right font-sans whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => inspectAlgoTradeOnChart(trade)}
                                    className="px-2 py-1 rounded bg-blue-600/15 text-blue-600 dark:text-blue-400 hover:bg-blue-600/25 font-semibold text-[11px]"
                                  >
                                    View Chart
                                  </button>
                                  {trade.status === 'OPEN' && (
                                    <button
                                      type="button"
                                      onClick={() => closeAlgoTradeNow(trade.id)}
                                      className="px-2 py-1 rounded bg-rose-600/15 text-rose-600 dark:text-rose-400 hover:bg-rose-600/25 font-semibold text-[11px]"
                                    >
                                      Close
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Indian Exchanges Open/Close & Holiday Status Summary */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Indian Exchanges &amp; Holiday Hours
                      </h3>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {openMarketCount} Open · {closedMarketCount} Closed
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {activeHolidaysToday.length > 0
                        ? `Holiday today: ${activeHolidaysToday
                            .map((h) => `${h.country} (${h.name} · ${h.exchanges.join('/')})`)
                            .join(' | ')}`
                        : 'Live Indian exchange open/close tracking (IST) with daily AM / PM hours & synced NSE/BSE/MCX holidays.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncHolidays}
                      disabled={syncingHolidays}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingHolidays ? 'animate-spin' : ''}`} />
                      <span>{syncingHolidays ? 'Syncing...' : 'Sync Holidays'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('MARKETS')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>India Holiday Calendar &amp; Hours</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-px bg-slate-200 dark:bg-slate-800">
                  {globalMarketSessions.map((sess) => (
                      <button
                        key={sess.exchange}
                        type="button"
                        onClick={() => {
                          if (instruments.some((i) => i.symbol === sess.benchmarkSymbol)) {
                            selectBaseInstrument(sess.benchmarkSymbol);
                          }
                        }}
                        className="p-3 text-left bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {sess.exchange} · {sess.country}
                          </span>
                          <span
                            className={`text-[11px] font-semibold whitespace-nowrap ${
                              sess.isOpen
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : sess.status === 'HOLIDAY'
                                ? 'text-rose-600 dark:text-rose-400'
                                : sess.status === 'LUNCH_BREAK'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {sess.statusLabel}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {sess.localTimeAMPM} {sess.tzAbbr}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                          {sess.todayHoursAMPM}
                        </div>
                        {sess.activeHoliday && (
                          <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400 truncate">
                            Holiday: {sess.activeHoliday.name}
                          </div>
                        )}
                      </button>
                    ))}
                </div>
              </section>

              {/* Automated Strategies + Quick Execution Ticket + New AI Trade & FII/DII Column */}
              <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
                {syncState.visibleWidgets.strategyEngine && (
                  <div className="xl:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Automated Algorithmic Strategies
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Continuous execution over historical + live streaming signals with profit-lock stops.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuickModalOpen(true)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Engine</span>
                      </button>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {strategies.map((strat) => (
                        <div
                          key={strat.id}
                          className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => selectBaseInstrument(strat.symbol)}
                                className="text-xs font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 text-left"
                              >
                                {strat.name}
                              </button>
                              <span className="text-[11px] font-mono text-slate-500">
                                {strat.symbol} · {strat.timeframe}
                                {strat.selectedStrike ? ` · Strike ${strat.selectedStrike}` : ''}
                                {strat.tradeMode ? ` · ${strat.tradeMode.replace('OPTIONS_', '')}` : ''}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                              SL {strat.stopLossPct}% · TP {strat.takeProfitPct}% · Trail {strat.trailingStopPct}% · {strat.tradesCount} trades · Win {strat.winRate}%
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right font-mono tabular-nums">
                              <div
                                className={`text-xs font-semibold ${
                                  strat.realizedPnlUSD >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {strat.realizedPnlUSD >= 0 ? '+' : ''}
                                {formatCurrencyValue(strat.realizedPnlUSD, currency)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Last: {strat.lastSignal}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleProfitLock(strat)}
                              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                                strat.profitLockEnabled
                                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
                              }`}
                            >
                              {strat.profitLockEnabled ? 'Profit-Lock On' : 'Profit-Lock Off'}
                            </button>

                            <button
                              type="button"
                              onClick={() => triggerAlgoTradeNow(strat)}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-blue-600/15 text-blue-600 dark:text-blue-400 hover:bg-blue-600/25 transition-colors whitespace-nowrap shrink-0"
                            >
                              Enter Trade
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleStrategyStatus(strat)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                                strat.status === 'ACTIVE'
                                  ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600/25'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
                              }`}
                            >
                              {strat.status === 'ACTIVE' ? 'Active' : 'Paused'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Manual / Override Order Ticket */}
                {syncState.visibleWidgets.orderTicket && (
                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Order Execution Ticket
                        </h3>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {selectedInstrument.symbol} ·{' '}
                          {formatNativePrice(
                            selectedInstrument.price,
                            selectedInstrument.nativeCurrency
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('CHARTS_FNO')}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Option Chain
                      </button>
                    </div>

                    {stagedAiSetup && (
                      <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/30 text-[11px] space-y-1">
                        <div className="flex items-center justify-between font-semibold text-blue-700 dark:text-blue-300">
                          <span>AI Trade Staged: {stagedAiSetup.displayContract}</span>
                          <button
                            type="button"
                            onClick={() => setStagedAiSetup(null)}
                            className="text-slate-500 hover:text-slate-800 dark:hover:text-white"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-1 font-mono text-[10.5px]">
                          <div>Entry: ₹{stagedAiSetup.entryPrice}</div>
                          <div className="text-rose-600 dark:text-rose-400">
                            SL: ₹{stagedAiSetup.stopLossPrice}
                          </div>
                          <div className="text-emerald-600 dark:text-emerald-400 text-right">
                            T1: ₹{stagedAiSetup.target1Price} | T2: ₹{stagedAiSetup.target2Price}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Trade Execution Mode + Symbol Option Strike Price Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Trade Execution Mode
                        </label>
                        <select
                          value={ticketExecMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as
                              | 'SPOT_FUTURES'
                              | 'OPTION_CE'
                              | 'OPTION_PE';
                            setTicketExecMode(nextMode);
                            setOrderError(null);
                            if (nextMode !== 'SPOT_FUTURES' && selectedInstrument.lotSize) {
                              setOrderQty(String(selectedInstrument.lotSize));
                            }
                          }}
                          className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                        >
                          <option value="SPOT_FUTURES">Spot / Futures</option>
                          <option value="OPTION_CE">Option Call (CE)</option>
                          <option value="OPTION_PE">Option Put (PE)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Option Strike ({ticketStrikeRows.length} · {selectedInstrument.symbol})
                        </label>
                        <div className="flex items-center gap-1">
                          <select
                            value={activeTicketStrikeRow ? String(activeTicketStrikeRow.strike) : ''}
                            onChange={(e) => {
                              setTicketStrike(e.target.value ? Number(e.target.value) : '');
                              if (ticketExecMode === 'SPOT_FUTURES') {
                                setTicketExecMode('OPTION_CE');
                                if (selectedInstrument.lotSize) {
                                  setOrderQty(String(selectedInstrument.lotSize));
                                }
                              }
                            }}
                            className="w-full px-2 py-2 text-xs font-mono font-semibold rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200"
                          >
                            {ticketStrikeRows.map((row) => (
                              <option key={row.strike} value={String(row.strike)}>
                                {row.strike.toLocaleString('en-IN')}
                                {row.isATM ? ' (ATM)' : ''} ·{' '}
                                {ticketExecMode === 'OPTION_PE'
                                  ? `PE ₹${row.putLtp.toFixed(2)}`
                                  : `CE ₹${row.callLtp.toFixed(2)} | PE ₹${row.putLtp.toFixed(2)}`}
                              </option>
                            ))}
                          </select>
                          {activeTicketStrikeRow && (
                            <button
                              type="button"
                              title="Open Selected Option Strike Chart"
                              onClick={() => {
                                const optType: 'CE' | 'PE' =
                                  ticketExecMode === 'OPTION_PE' ? 'PE' : 'CE';
                                const ltp =
                                  optType === 'CE'
                                    ? activeTicketStrikeRow.callLtp
                                    : activeTicketStrikeRow.putLtp;
                                handleSelectOptionContract({
                                  contractSymbol:
                                    optType === 'CE'
                                      ? activeTicketStrikeRow.callContract
                                      : activeTicketStrikeRow.putContract,
                                  underlying: selectedInstrument.symbol,
                                  expiry: ticketOptionChain?.expiry || 'CURRENT',
                                  daysToExpiry: 5,
                                  strike: activeTicketStrikeRow.strike,
                                  optionType: optType,
                                  ltp,
                                  exchange: selectedInstrument.exchange,
                                  lotSize: selectedInstrument.lotSize || 1,
                                  iv: activeTicketStrikeRow.iv,
                                  oi:
                                    optType === 'CE'
                                      ? activeTicketStrikeRow.callOi
                                      : activeTicketStrikeRow.putOi,
                                  volume:
                                    optType === 'CE'
                                      ? activeTicketStrikeRow.callVol
                                      : activeTicketStrikeRow.putVol,
                                });
                                setActiveTab('CHARTS_FNO');
                              }}
                              className="px-2 py-2 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                            >
                              Chart
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {ticketExecMode === 'SPOT_FUTURES' &&
                    isNonTradableSpotIndex(selectedInstrument) ? (
                      <div className="space-y-3 text-xs">
                        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-800 dark:text-amber-200 space-y-1.5">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span>SEBI Rule: Spot Index Not Directly Tradable</span>
                          </div>
                          <p className="leading-relaxed text-[11px] text-amber-900/90 dark:text-amber-200/90">
                            In the Indian stock market, benchmark indices (
                            <strong>
                              NIFTY 50, NIFTY BANK, SENSEX, BANKEX, NIFTY Mid Select, NIFTY Fin Service
                            </strong>
                            ) are price &amp; derivative anchors only. Choose{' '}
                            <strong>Option Call (CE)</strong> / <strong>Put (PE)</strong> Strike above or switch to Index Futures.
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setTicketExecMode('OPTION_CE');
                              if (selectedInstrument.lotSize) {
                                setOrderQty(String(selectedInstrument.lotSize));
                              }
                            }}
                            className="py-2 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition-colors"
                          >
                            Trade Call (CE) Strike
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTicketExecMode('OPTION_PE');
                              if (selectedInstrument.lotSize) {
                                setOrderQty(String(selectedInstrument.lotSize));
                              }
                            }}
                            className="py-2 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold transition-colors"
                          >
                            Trade Put (PE) Strike
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const futSym = getFuturesSymbol(selectedInstrument.symbol);
                              if (instruments.some((i) => i.symbol === futSym)) {
                                selectBaseInstrument(futSym);
                              }
                            }}
                            className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors"
                          >
                            Switch to {getFuturesSymbol(selectedInstrument.symbol)} (Trade Futures)
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('CHARTS_FNO')}
                            className="w-full py-2 px-3 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/25 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 font-semibold transition-colors"
                          >
                            Open {selectedInstrument.symbol} Full Option Chain (CE / PE)
                          </button>
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handleQuickOrderSubmit} className="space-y-3">
                        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setOrderSide('BUY')}
                            className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                              orderSide === 'BUY'
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Buy / Long
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderSide('SELL')}
                            className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                              orderSide === 'SELL'
                                ? 'bg-rose-600 text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Sell / Short
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                              Order Type
                            </label>
                            <select
                              value={orderType}
                              onChange={(e) => setOrderType(e.target.value as 'MARKET' | 'LIMIT')}
                              className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                            >
                              <option value="MARKET">Market Instant</option>
                              <option value="LIMIT">Limit Order</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                              Quantity {selectedInstrument.lotSize ? `(Lot ${selectedInstrument.lotSize})` : ''}
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={orderQty}
                              onChange={(e) => setOrderQty(e.target.value)}
                              className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        </div>

                        {orderType === 'LIMIT' && (
                          <div>
                            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                              Limit Price ({selectedInstrument.nativeCurrency})
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              value={limitPrice}
                              onChange={(e) => setLimitPrice(e.target.value)}
                              placeholder={String(
                                ticketExecMode === 'OPTION_CE' && activeTicketStrikeRow
                                  ? activeTicketStrikeRow.callLtp
                                  : ticketExecMode === 'OPTION_PE' && activeTicketStrikeRow
                                  ? activeTicketStrikeRow.putLtp
                                  : selectedInstrument.price
                              )}
                              className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        {(() => {
                          const execUnitPx =
                            ticketExecMode === 'OPTION_CE' && activeTicketStrikeRow
                              ? activeTicketStrikeRow.callLtp
                              : ticketExecMode === 'OPTION_PE' && activeTicketStrikeRow
                              ? activeTicketStrikeRow.putLtp
                              : selectedInstrument.price;
                          const execContractLabel =
                            ticketExecMode !== 'SPOT_FUTURES' && activeTicketStrikeRow
                              ? `${selectedInstrument.symbol} ${activeTicketStrikeRow.strike} ${
                                  ticketExecMode === 'OPTION_CE' ? 'CE' : 'PE'
                                }`
                              : selectedInstrument.symbol;
                          return (
                            <>
                              <div className="space-y-1 pt-1">
                                {ticketExecMode !== 'SPOT_FUTURES' && activeTicketStrikeRow && (
                                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                    <span>Contract Premium</span>
                                    <span className="font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-400">
                                      {execContractLabel} @{' '}
                                      {formatNativePrice(
                                        execUnitPx,
                                        selectedInstrument.nativeCurrency
                                      )}
                                    </span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                  <span>Estimated Notional</span>
                                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                                    {formatCurrencyValue(
                                      toUSD(
                                        execUnitPx * Math.max(1, Number(orderQty) || 1),
                                        selectedInstrument.nativeCurrency
                                      ),
                                      currency
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                  <span>Brokerage ({orderSide} Order)</span>
                                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                                    ₹20.00 flat
                                  </span>
                                </div>
                                {(selectedExchangeSession.settlementMethodLabel ||
                                  selectedExchangeSession.subSessionLabel) && (
                                  <div className="mt-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-[10.5px] space-y-0.5">
                                    {selectedExchangeSession.subSessionLabel && (
                                      <div className="font-semibold text-blue-700 dark:text-blue-300">
                                        {selectedExchangeSession.subSessionLabel}
                                      </div>
                                    )}
                                    {selectedExchangeSession.settlementMethodLabel && (
                                      <div className="text-slate-600 dark:text-slate-400">
                                        {selectedExchangeSession.settlementMethodLabel}
                                      </div>
                                    )}
                                    {selectedExchangeSession.fnoCutoffLabel && (
                                      <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                                        {selectedExchangeSession.fnoCutoffLabel}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Execution Routing: Safe Paper Desk vs Connected Zerodha / Angel One Demat */}
                              <div className="pt-1 border-t border-slate-200 dark:border-slate-800 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    Execution Routing
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveTab('REPORTS_VAULT');
                                      setReportsSubTab('VAULT');
                                    }}
                                    className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    Manage Broker Vault
                                  </button>
                                </div>
                                <select
                                  value={selectedBrokerConnId}
                                  onChange={(e) => {
                                    setSelectedBrokerConnId(e.target.value);
                                    setConfirmLiveBrokerOrder(false);
                                    setOrderError(null);
                                  }}
                                  className="w-full px-2.5 py-2 text-xs font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                                >
                                  <option value="">Paper Simulation Desk (Default Safe)</option>
                                  {brokerConnections.map((conn) => (
                                    <option key={conn.id} value={conn.id}>
                                      {conn.broker} · {conn.clientCode || conn.maskedKey} (
                                      {conn.environment === 'LIVE'
                                        ? conn.sessionActive
                                          ? 'LIVE Session Active'
                                          : 'LIVE · Login in Vault'
                                        : 'PAPER Only'}
                                      )
                                    </option>
                                  ))}
                                </select>

                                {selectedBrokerConnection &&
                                  (selectedBrokerConnection.environment !== 'LIVE' ||
                                    !selectedBrokerConnection.sessionActive) && (
                                    <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200">
                                      Switch this connection to LIVE and complete today&apos;s Zerodha OAuth or Angel One TOTP login in Vault before live execution.
                                    </div>
                                  )}

                                {selectedBrokerConnection &&
                                  selectedBrokerConnection.environment === 'LIVE' &&
                                  selectedBrokerConnection.sessionActive && (
                                    <label className="flex items-start gap-2 p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-800 dark:text-rose-200 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={confirmLiveBrokerOrder}
                                        onChange={(e) => setConfirmLiveBrokerOrder(e.target.checked)}
                                        className="mt-0.5 rounded border-rose-400 text-rose-600 focus:ring-rose-500"
                                      />
                                      <span>
                                        Confirm <strong>LIVE Real-Money</strong> order on{' '}
                                        <strong>{selectedBrokerConnection.broker}</strong> (
                                        {selectedBrokerConnection.clientCode || selectedBrokerConnection.maskedKey})
                                      </span>
                                    </label>
                                  )}
                              </div>

                              <button
                                type="submit"
                                disabled={
                                  Boolean(
                                    selectedBrokerConnId &&
                                      (!selectedBrokerConnection ||
                                        selectedBrokerConnection.environment !== 'LIVE' ||
                                        !selectedBrokerConnection.sessionActive ||
                                        !confirmLiveBrokerOrder)
                                  )
                                }
                                className={`w-full py-2.5 text-xs font-semibold rounded-lg text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                  orderSide === 'BUY'
                                    ? 'bg-emerald-600 hover:bg-emerald-700'
                                    : 'bg-rose-600 hover:bg-rose-700'
                                }`}
                              >
                                {selectedBrokerConnection &&
                                selectedBrokerConnection.environment === 'LIVE' &&
                                selectedBrokerConnection.sessionActive
                                  ? `Send LIVE ${orderSide} ${execContractLabel}`
                                  : `Execute ${orderSide} ${execContractLabel}`}
                              </button>
                            </>
                          );
                        })()}

                        {orderError && (
                          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{orderError}</span>
                          </div>
                        )}

                        {orderFeedback && (
                          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>{orderFeedback}</span>
                          </div>
                        )}
                      </form>
                    )}
                  </div>
                )}

                {/* New Column: AI Trade & FII/DII Deep Research Desk */}
                <OverviewAiTradeColumn
                  snapshot={aiTradeSnapshot}
                  loading={aiTradeLoading}
                  preferredRatio={aiPreferredRatio}
                  onChangePreferredRatio={(ratio) => {
                    setAiPreferredRatio(ratio);
                    loadAiTrades(false, aiMinMovePct, ratio);
                  }}
                  onRunScan={() => loadAiTrades(true, aiMinMovePct, aiPreferredRatio)}
                  onInspectSetupChart={inspectAiSetupChart}
                  onStageOrderTicket={stageAiOrderTicket}
                  onOpenFullDesk={() => setActiveTab('AI_TRADES')}
                />
              </div>

              {/* Open Positions & Recent Executions */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {syncState.visibleWidgets.positionsPanel && (
                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Active Positions ({positions.length})
                      </h3>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Live Mark-to-Market
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2 px-3 text-left font-medium">Symbol</th>
                            <th className="py-2 px-3 text-left font-medium">Side</th>
                            <th className="py-2 px-3 text-right font-medium">Qty</th>
                            <th className="py-2 px-3 text-right font-medium">Entry</th>
                            <th className="py-2 px-3 text-right font-medium">LTP</th>
                            <th className="py-2 px-3 text-right font-medium">Unrealized P&L</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                          {positions.map((pos) => (
                            <tr
                              key={pos.symbol}
                              onClick={() => {
                                const matchingTrade = algoTrades.find(
                                  (t) => t.symbol === pos.symbol && t.status === 'OPEN'
                                );
                                if (matchingTrade) {
                                  inspectAlgoTradeOnChart(matchingTrade);
                                } else {
                                  const slPx = Number(
                                    (
                                      pos.avgEntryPrice * (pos.side === 'LONG' ? 0.991 : 1.009)
                                    ).toFixed(pos.avgEntryPrice < 10 ? 4 : 2)
                                  );
                                  const tpPx = Number(
                                    (
                                      pos.avgEntryPrice * (pos.side === 'LONG' ? 1.022 : 0.978)
                                    ).toFixed(pos.avgEntryPrice < 10 ? 4 : 2)
                                  );
                                  inspectAlgoTradeOnChart({
                                    id: `POS-${pos.symbol}`,
                                    strategyId: 'position',
                                    strategyName: pos.strategyName,
                                    symbol: pos.symbol,
                                    assetClass: pos.assetClass,
                                    side: pos.side,
                                    status: 'OPEN',
                                    quantity: pos.quantity,
                                    nativeCurrency: pos.nativeCurrency,
                                    entryTime: new Date(Date.now() - 30 * 60_000).toISOString(),
                                    entryPrice: pos.avgEntryPrice,
                                    currentPrice: pos.currentPrice,
                                    exitTime: null,
                                    exitPrice: null,
                                    stopLossPrice: slPx,
                                    takeProfitPrice: tpPx,
                                    trailingStopPrice: slPx,
                                    stopLossHit: false,
                                    exitReason: 'ONGOING',
                                    realizedPnlUSD: 0,
                                    unrealizedPnlUSD: pos.unrealizedPnlUSD,
                                    unrealizedPnlPct: pos.unrealizedPnlPct,
                                    demandZone: {
                                      low: Number((pos.avgEntryPrice * 0.991).toFixed(2)),
                                      high: Number((pos.avgEntryPrice * 0.998).toFixed(2)),
                                    },
                                    supplyZone: {
                                      low: Number((pos.avgEntryPrice * 1.015).toFixed(2)),
                                      high: Number((pos.avgEntryPrice * 1.022).toFixed(2)),
                                    },
                                  });
                                }
                              }}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                                {pos.symbol}
                              </td>
                              <td
                                className={`py-2.5 px-3 font-semibold ${
                                  pos.side === 'LONG'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {pos.side}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                                {pos.quantity}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                                {formatNativePrice(pos.avgEntryPrice, pos.nativeCurrency)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-900 dark:text-white">
                                {formatNativePrice(pos.currentPrice, pos.nativeCurrency)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-semibold ${
                                  pos.unrealizedPnlUSD >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {pos.unrealizedPnlUSD >= 0 ? '+' : ''}
                                {formatCurrencyValue(pos.unrealizedPnlUSD, currency)} ({pos.unrealizedPnlPct >= 0 ? '+' : ''}
                                {pos.unrealizedPnlPct.toFixed(2)}%)
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {syncState.visibleWidgets.executionTape && (
                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Recent Automated & Desk Executions
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setReportsSubTab('REPORTS');
                          setActiveTab('REPORTS_VAULT');
                        }}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Full Audit & Tax Export
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2 px-3 text-left font-medium">Time</th>
                            <th className="py-2 px-3 text-left font-medium">Symbol</th>
                            <th className="py-2 px-3 text-left font-medium">Side</th>
                            <th className="py-2 px-3 text-right font-medium">Fill</th>
                            <th className="py-2 px-3 text-right font-medium">Realized P&L</th>
                            <th className="py-2 px-3 text-right font-medium">Latency</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                          {fills.slice(0, 6).map((f) => (
                            <tr
                              key={f.id}
                              onClick={() => inspectFillOnChart(f)}
                              title="Click to inspect trade on chart"
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="py-2.5 px-3 text-slate-500">
                                {new Date(f.timestamp).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                                {f.symbol}
                              </td>
                              <td
                                className={`py-2.5 px-3 font-semibold ${
                                  f.side === 'BUY'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {f.side}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-800 dark:text-slate-200">
                                {formatNativePrice(f.fillPrice, f.nativeCurrency)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-semibold ${
                                  f.realizedPnlUSD >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {f.realizedPnlUSD >= 0 ? '+' : ''}
                                {formatCurrencyValue(f.realizedPnlUSD, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-500">
                                {f.latencyMs}ms
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              <OverviewFiiDiiStrip
                snapshot={fiiDiiSnapshot}
                loading={fiiDiiLoading}
                onSync={() => loadFiiDii(true)}
                onOpenFullView={() => setActiveTab('FII_DII')}
              />

              <OverviewIpoColumns
                feed={ipoFeed}
                loading={ipoLoading}
                onSync={() => loadIpoFeed(true)}
                onSelectIpo={setSelectedIpo}
                onOpenFullIpoPage={() => setActiveTab('IPO_WATCH')}
              />
            </>
          )}

          {activeTab === 'AI_TRADES' && (
            <AiTradeDeskView
              snapshot={aiTradeSnapshot}
              loading={aiTradeLoading}
              minMovePct={aiMinMovePct}
              preferredRatio={aiPreferredRatio}
              onChangeMinMovePct={(val) => {
                setAiMinMovePct(val);
                loadAiTrades(false, val, aiPreferredRatio);
              }}
              onChangePreferredRatio={(ratio) => {
                setAiPreferredRatio(ratio);
                loadAiTrades(false, aiMinMovePct, ratio);
              }}
              onRunScan={() => loadAiTrades(true, aiMinMovePct, aiPreferredRatio)}
              onInspectSetupChart={inspectAiSetupChart}
              onStageOrderTicket={stageAiOrderTicket}
              onAutoEnterAlgo={autoEnterAiAlgo}
              onSendToBacktester={(setup) => {
                selectBaseInstrument(setup.underlying || setup.symbol);
                setPreferredBacktestStrategy(setup.strategyPayoffId);
                setActiveTab('BACKTESTER');
              }}
            />
          )}

          {activeTab === 'CHARTS_FNO' && (
            <div className="space-y-4">
              <div ref={fnoChartRef}>
                <CandlestickChart
                  instrument={activeChartInstrument}
                  candles={candles}
                  timeframe={timeframe}
                  onTimeframeChange={setTimeframe}
                  recentFills={fills}
                  loading={candlesLoading}
                  holidays={holidays}
                  onBackToSpot={selectedOption ? clearSelectedOption : undefined}
                  spotSymbol={selectedSymbol}
                  inspectedTrade={liveInspectedTrade}
                  onClearInspectedTrade={() => setInspectedTrade(null)}
                  onOpenFullScreen={openMarketChartFullScreen}
                  onSwitchToFutures={(futSym) => {
                    if (instruments.some((i) => i.symbol === futSym)) {
                      selectBaseInstrument(futSym);
                    }
                  }}
                />
              </div>
              <BullBearSentimentMeter
                instrument={activeChartInstrument}
                spotSymbol={selectedSymbol}
                onSelectPlaybookStrategy={(strategyId, sym) => {
                  if (instruments.some((i) => i.symbol === sym)) {
                    selectBaseInstrument(sym);
                  }
                  setPreferredBacktestStrategy(strategyId);
                  setActiveTab('BACKTESTER');
                }}
              />
              <OptionChainDesk
                instruments={instruments}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={selectBaseInstrument}
                selectedOptionContract={selectedOption?.contractSymbol ?? null}
                onSelectOptionContract={handleSelectOptionContract}
                onPlaceOptionOrder={async (payload) => {
                  const res = await placeOrder(payload);
                  if (!res.ok && res.error) {
                    setOrderError(res.error);
                  }
                }}
                holidays={holidays}
              />
            </div>
          )}

          {activeTab === 'BACKTESTER' && (
            <BacktesterView
              instruments={instruments}
              selectedSymbol={selectedSymbol}
              currency={currency}
              onDeployStrategy={handleCreateStrategy}
              onOpenEquityFullScreen={openEquityChartFullScreen}
              preferredPayoffStrategy={preferredBacktestStrategy}
              onConsumePreferredPayoffStrategy={() => setPreferredBacktestStrategy(null)}
            />
          )}

          {activeTab === 'NEWS_AI' && (
            <NewsSentimentView
              news={news}
              onSelectSymbol={(sym) => {
                if (instruments.some((i) => i.symbol === sym)) {
                  selectBaseInstrument(sym);
                  setActiveTab('OVERVIEW');
                }
              }}
            />
          )}

          {activeTab === 'LIQUIDITY' && (
            <LiquidityConvergenceView
              onInspectOrderBlock={inspectLiquidityOrderBlock}
            />
          )}

          {activeTab === 'IPO_WATCH' && (
            <IpoWatchView
              feed={ipoFeed}
              loading={ipoLoading}
              onSync={() => loadIpoFeed(true)}
              onSelectIpo={setSelectedIpo}
            />
          )}

          {activeTab === 'FII_DII' && (
            <FiiDiiAnalyticsView
              snapshot={fiiDiiSnapshot}
              loading={fiiDiiLoading}
              onSync={() => {
                loadFiiDii(true);
                loadDeepFiiDii(true);
              }}
              deepSnapshot={deepFiiDiiSnapshot}
              deepLoading={deepFiiDiiLoading}
              instruments={instruments}
              onRefreshDeep={() => loadDeepFiiDii(true)}
              onPlotZonesOnChart={plotInstitutionalZonesOnChart}
              onOpenOptionChain={(sym) => {
                if (instruments.some((i) => i.symbol === sym)) {
                  selectBaseInstrument(sym);
                  setActiveTab('CHARTS_FNO');
                }
              }}
            />
          )}

          {activeTab === 'SEBI_RULES' && (
            <SebiComplianceView
              instruments={instruments}
              sebiSnapshot={sebiSnapshot}
              sebiLoading={sebiLoading}
              onRefreshSebiRules={() => loadSebiRules(true)}
              onOpenInstrumentChart={(sym, fullScreen) => {
                if (instruments.some((i) => i.symbol === sym)) {
                  selectBaseInstrument(sym);
                  if (fullScreen) {
                    openMarketChartFullScreen();
                  } else {
                    setActiveTab('OVERVIEW');
                  }
                }
              }}
              onOpenOptionChain={(sym) => {
                if (instruments.some((i) => i.symbol === sym)) {
                  selectBaseInstrument(sym);
                  setActiveTab('CHARTS_FNO');
                }
              }}
            />
          )}

          {activeTab === 'MARKETS' && (
            <GlobalMarketsHolidayView
              snapshot={marketsSnapshot}
              holidays={holidays}
              syncingHolidays={syncingHolidays}
              onSyncHolidays={handleSyncHolidays}
              onSelectBenchmark={(sym) => {
                if (instruments.some((i) => i.symbol === sym)) {
                  selectBaseInstrument(sym);
                  setActiveTab('OVERVIEW');
                }
              }}
            />
          )}

          {activeTab === 'REPORTS_VAULT' && (
            <div className="space-y-4">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setReportsSubTab('REPORTS')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    reportsSubTab === 'REPORTS'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Alerts, Audit Logs & Tax Exports</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReportsSubTab('VAULT')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    reportsSubTab === 'VAULT'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>2FA Security, Encrypted Vault & Sync</span>
                </button>
              </div>

              {reportsSubTab === 'REPORTS' ? (
                <ReportsAndAlertsView
                  instruments={instruments}
                  fills={fills}
                  alerts={alerts}
                  currency={currency}
                  onCreateAlert={handleCreateAlert}
                  onDeleteAlert={handleDeleteAlert}
                  onInspectFill={inspectFillOnChart}
                />
              ) : (
                <SecurityVaultView
                  authToken={authToken}
                  onSetAuthToken={setAuthToken}
                  syncState={syncState}
                  onUpdateSync={handleUpdateSync}
                  instruments={instruments}
                  positions={positions}
                  currency={currency}
                  onConnectionsChange={setBrokerConnections}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb Navigation (<= 15% mobile height cap, >= 44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 grid grid-cols-10"
      >
        {(
          [
            ['OVERVIEW', 'Desk', Activity],
            ['AI_TRADES', 'AI Trade', Brain],
            ['CHARTS_FNO', 'F&O', CandleIcon],
            ['LIQUIDITY', 'Flow', Layers],
            ['IPO_WATCH', 'IPO', Rocket],
            ['FII_DII', 'FII/DII', Orbit],
            ['BACKTESTER', 'Backtest', FlaskConical],
            ['NEWS_AI', 'News', Newspaper],
            ['SEBI_RULES', 'SEBI', Scale],
            ['REPORTS_VAULT', 'Vault', Shield],
          ] as [ActiveTab, string, React.ComponentType<{ className?: string }>][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === id
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Deploy New Automated Strategy Modal */}
      {quickModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Deploy Automated Algo Strategy
              </h3>
              <button
                type="button"
                onClick={() => setQuickModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleModalCreateStrategy} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Strategy Name
                </label>
                <input
                  type="text"
                  value={newStratName}
                  onChange={(e) => setNewStratName(e.target.value)}
                  placeholder="e.g., NIFTY 50 & MCX Gold Momentum Engine"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    Instrument
                  </label>
                  <select
                    value={newStratSymbol}
                    onChange={(e) => {
                      setNewStratSymbol(e.target.value);
                      setNewStratStrike(null);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    {instruments.map((i) => (
                      <option key={i.symbol} value={i.symbol}>
                        {i.symbol} ({i.assetClass})
                      </option>
                    ))}
                  </select>
                  {isNonTradableSpotIndex({
                    symbol: newStratSymbol,
                    assetClass: instruments.find((i) => i.symbol === newStratSymbol)?.assetClass || 'STOCKS',
                  } as MarketInstrument) && (
                    <div className="mt-1 text-[10px] text-amber-600 dark:text-amber-400">
                      SEBI: Routes to {getFuturesSymbol(newStratSymbol)} Futures or Option Strikes.
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    Strategy Model
                  </label>
                  <select
                    value={newStratType}
                    onChange={(e) => setNewStratType(e.target.value as StrategyType)}
                    className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="PROFIT_LOCK_TRAILING">Profit-Lock Trailing</option>
                    <option value="EMA_CROSSOVER">EMA Crossover</option>
                    <option value="RSI_MEAN_REVERSION">RSI Mean Reversion</option>
                    <option value="BOLLINGER_BREAKOUT">Bollinger Breakout</option>
                    <option value="VWAP_MOMENTUM">VWAP Momentum</option>
                    <option value="SUPERTREND_MOMENTUM">Supertrend Momentum</option>
                    <option value="MACD_ICHIMOKU_TREND">MACD + Ichimoku Cloud</option>
                    <option value="ORB_PIVOT_BREAKOUT">ORB Pivot Breakout</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    Trade Execution Mode
                  </label>
                  <select
                    value={newStratTradeMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as BacktestTradeMode;
                      setNewStratTradeMode(nextMode);
                      if (nextMode === 'SPOT_FUTURES') setNewStratPayoffStrategy(null);
                      else if (nextMode === 'OPTIONS_MULTI_LEG' && !newStratPayoffStrategy) {
                        setNewStratPayoffStrategy('BULL_CALL_SPREAD');
                      }
                    }}
                    className="w-full px-2.5 py-2 font-semibold rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200"
                  >
                    <option value="OPTIONS_AUTO_CE_PE">Options: Auto CE &amp; PE</option>
                    <option value="OPTIONS_CE_ONLY">Options: Call (CE) Only</option>
                    <option value="OPTIONS_PE_ONLY">Options: Put (PE) Only</option>
                    <option value="OPTIONS_MULTI_LEG">Options: Multi-Leg Strategy (36)</option>
                    <option value="SPOT_FUTURES">Spot / Futures</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">
                    Option Strike ({modalStrikeRows.length} · {newStratSymbol})
                  </label>
                  <select
                    value={newStratStrike ? String(newStratStrike) : ''}
                    disabled={newStratTradeMode === 'SPOT_FUTURES'}
                    onChange={(e) =>
                      setNewStratStrike(e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full px-2.5 py-2 font-mono font-semibold rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 disabled:opacity-45"
                  >
                    <option value="">Auto (ATM Dynamic)</option>
                    {modalStrikeRows.map((st) => (
                      <option key={st.strike} value={String(st.strike)}>
                        {st.strike.toLocaleString('en-IN')}
                        {st.isATM ? ' (ATM)' : ''} · CE ₹{st.callLtp.toFixed(1)} | PE ₹
                        {st.putLtp.toFixed(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Options Payoff Template (36 Strategies · Optional)
                </label>
                <select
                  value={newStratPayoffStrategy ?? ''}
                  disabled={newStratTradeMode === 'SPOT_FUTURES'}
                  onChange={(e) => {
                    const val = (e.target.value || null) as OptionPayoffStrategyId | null;
                    setNewStratPayoffStrategy(val);
                    if (val) setNewStratTradeMode('OPTIONS_MULTI_LEG');
                  }}
                  className="w-full px-2.5 py-2 font-semibold rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 disabled:opacity-45"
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

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={newStratSize}
                    onChange={(e) => setNewStratSize(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">SL %</label>
                  <input
                    type="number"
                    step="0.1"
                    value={newStratSL}
                    onChange={(e) => setNewStratSL(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">TP %</label>
                  <input
                    type="number"
                    step="0.1"
                    value={newStratTP}
                    onChange={(e) => setNewStratTP(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Trail %</label>
                  <input
                    type="number"
                    step="0.05"
                    value={newStratTrail}
                    onChange={(e) => setNewStratTrail(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setQuickModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                >
                  Activate Strategy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <IpoDetailModal ipo={selectedIpo} onClose={() => setSelectedIpo(null)} />
    </div>
  );
}
