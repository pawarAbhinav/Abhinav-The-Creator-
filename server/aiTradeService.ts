import { GoogleGenAI, Type } from '@google/genai';
import {
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
} from '../src/shared/optionStrategyDefs';
import {
  computeEMA,
  computeRSI,
  getBaseUnderlyingSymbol,
  getFuturesSymbol,
  getInstrumentExpiries,
  isExchangeOpen,
  isNonTradableSpotIndex,
} from '../src/shared/quantEngine';
import type {
  AiCatalystFeedItem,
  AiTradeDiagnostic,
  AiTradeFiiDiiDossier,
  AiTradeHorizon,
  AiTradeReasonFactor,
  AiTradeRiskRatio,
  AiTradeScanSnapshot,
  AiTradeSegment,
  AiTradeSetup,
  CandleBar,
  CandlestickTimeframeSignal,
  ExchangeHolidayEntry,
  FiiDiiAlignmentTag,
  MarketInstrument,
  OptionChainSnapshot,
  OptionPayoffStrategyId,
  Timeframe,
} from '../src/shared/types';
import { detectCandlestickPattern, fetchLiveCatalystFeed } from './catalystIntelService';
import { getLiveFiiDiiData } from './fiiDiiService';
import { getInstitutionalDeepSnapshot } from './institutionalDeepService';
import { getLiquidityConvergenceSnapshot } from './liquidityService';

export interface AiTradeEngineDeps {
  getInstruments: () => MarketInstrument[];
  getAlgoTrades: () => import('../src/shared/types').AlgoTradeRecord[];
  getHolidays: () => ExchangeHolidayEntry[];
  getIndiaVix: () => Promise<number>;
  fetchCandles: (inst: MarketInstrument, tf: Timeframe, barsCount: number) => Promise<CandleBar[]>;
  getOptionChain: (inst: MarketInstrument) => Promise<OptionChainSnapshot>;
}

const CACHE_TTL_MS = 45_000;
const scanCache = new Map<string, { data: AiTradeScanSnapshot; expiresAt: number }>();

function roundPx(val: number, refPrice?: number): number {
  const px = refPrice ?? val;
  if (px < 10) return Number(val.toFixed(4));
  if (px < 150) return Number(val.toFixed(2));
  return Number(val.toFixed(2));
}

function calcATR(candles: CandleBar[], period = 14): number {
  if (candles.length < 3) {
    const last = candles[candles.length - 1];
    return last ? Math.max(last.high - last.low, last.close * 0.005) : 1;
  }
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-Math.min(period, trs.length));
  const avg = slice.reduce((a, b) => a + b, 0) / Math.max(slice.length, 1);
  return avg > 0 ? avg : candles[candles.length - 1].close * 0.006;
}

function resolveSegmentLabel(seg: Exclude<AiTradeSegment, 'ALL'>): string {
  switch (seg) {
    case 'INDICES_OPTIONS':
      return 'Indices Option PE/CE';
    case 'STOCK_OPTIONS':
      return 'NSE/BSE Stock Option PE/CE';
    case 'COMMODITY_OPTIONS':
      return 'MCX Commodity PE/CE';
    case 'CURRENCY':
      return 'NSE-CDS Currency';
    case 'FUTURES':
      return 'Futures (FUT)';
    case 'BTST':
      return 'BTST Momentum';
    case 'HEDGING':
      return 'Defined-Risk Hedge';
  }
}

function resolveHorizonMeta(
  horizon: AiTradeHorizon,
  customWindow?: string
): { horizon: AiTradeHorizon; horizonLabel: string; holdingWindow: string } {
  if (horizon === 'WEEKLY') {
    return {
      horizon: 'WEEKLY',
      horizonLabel: 'Weekly AI Trade',
      holdingWindow: customWindow ?? '1–7 Days (Weekly)',
    };
  }
  if (horizon === 'SHORT_TERM') {
    return {
      horizon: 'SHORT_TERM',
      horizonLabel: 'Short Term AI Trade',
      holdingWindow: customWindow ?? '1–4 Weeks (Swing)',
    };
  }
  return {
    horizon: 'LONG_TERM',
    horizonLabel: 'Long Term AI Trade',
    holdingWindow: customWindow ?? '1–6 Months (Positional)',
  };
}

function buildDirectionalLevels(params: {
  entryPrice: number;
  direction: 'BUY' | 'SELL';
  atr: number;
  swingSupport: number;
  swingResistance: number;
  minMovePct: number;
  maxSlPctCap: number;
  minSlPctFloor: number;
}) {
  const {
    entryPrice,
    direction,
    atr,
    swingSupport,
    swingResistance,
    minMovePct,
    maxSlPctCap,
    minSlPctFloor,
  } = params;

  const minRiskForTargetPct = minMovePct / 2;
  const effectiveFloorPct = Math.max(minSlPctFloor, minRiskForTargetPct);

  const swingDist =
    direction === 'BUY'
      ? Math.max(0, entryPrice - swingSupport)
      : Math.max(0, swingResistance - entryPrice);

  const rawAtrSlDist = atr * 0.68;
  const candidateDist = swingDist > 0 ? Math.min(rawAtrSlDist, swingDist * 0.85) : rawAtrSlDist;
  const rawPct = entryPrice > 0 ? (candidateDist / entryPrice) * 100 : effectiveFloorPct;

  const clampedRiskPct = Math.max(effectiveFloorPct, Math.min(maxSlPctCap, rawPct));
  const riskDist = Math.max(0.0001, (entryPrice * clampedRiskPct) / 100);

  const rawSl = direction === 'BUY' ? entryPrice - riskDist : entryPrice + riskDist;
  const rawT1 = direction === 'BUY' ? entryPrice + riskDist * 2 : entryPrice - riskDist * 2;
  const rawT2 = direction === 'BUY' ? entryPrice + riskDist * 3 : entryPrice - riskDist * 3;

  const stopLossPrice = Math.max(0.05, roundPx(rawSl, entryPrice));
  const target1Price = Math.max(0.05, roundPx(rawT1, entryPrice));
  const target2Price = Math.max(0.05, roundPx(rawT2, entryPrice));

  const actualRiskPts = Math.abs(entryPrice - stopLossPrice);
  const actualT1Pts = Math.abs(target1Price - entryPrice);
  const actualT2Pts = Math.abs(target2Price - entryPrice);

  return {
    stopLossPrice,
    target1Price,
    target2Price,
    riskPct: Number(((actualRiskPts / Math.max(entryPrice, 0.0001)) * 100).toFixed(2)),
    reward1Pct: Number(((actualT1Pts / Math.max(entryPrice, 0.0001)) * 100).toFixed(2)),
    reward2Pct: Number(((actualT2Pts / Math.max(entryPrice, 0.0001)) * 100).toFixed(2)),
    minSlPoints: roundPx(actualRiskPts, entryPrice),
    target1Points: roundPx(actualT1Pts, entryPrice),
    target2Points: roundPx(actualT2Pts, entryPrice),
  };
}

interface TechnicalAnalysisSummary {
  ema9: number;
  ema21: number;
  ema50: number;
  emaBias: AiTradeSetup['emaBias'];
  rsi14: number;
  atr14: number;
  atrPct: number;
  swingSupport: number;
  swingResistance: number;
  trendScore: number;
}

function analyzeCandles(inst: MarketInstrument, candles: CandleBar[]): TechnicalAnalysisSummary {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);

  const ema9Arr = computeEMA(closes, 9);
  const ema21Arr = computeEMA(closes, 21);
  const ema50Arr = computeEMA(closes, 50);
  const rsiArr = computeRSI(closes, 14);

  const price = inst.price;
  const ema9 = roundPx(ema9Arr[ema9Arr.length - 1] ?? price, price);
  const ema21 = roundPx(ema21Arr[ema21Arr.length - 1] ?? price, price);
  const ema50 = roundPx(ema50Arr[ema50Arr.length - 1] ?? price, price);
  const prevEma9 = ema9Arr[ema9Arr.length - 2] ?? ema9;
  const prevEma21 = ema21Arr[ema21Arr.length - 2] ?? ema21;

  let emaBias: AiTradeSetup['emaBias'] = 'CONSOLIDATION';
  if (prevEma9 <= prevEma21 && ema9 > ema21) emaBias = 'CROSSOVER_UP';
  else if (prevEma9 >= prevEma21 && ema9 < ema21) emaBias = 'CROSSOVER_DOWN';
  else if (ema9 > ema21 && ema21 >= ema50) emaBias = 'BULLISH_STACK';
  else if (ema9 < ema21 && ema21 <= ema50) emaBias = 'BEARISH_STACK';

  const rsi14 = Number((rsiArr[rsiArr.length - 1] ?? 50).toFixed(1));
  const atr14 = roundPx(calcATR(candles, 14), price);
  const atrPct = Number(((atr14 / Math.max(price, 0.0001)) * 100).toFixed(2));

  const recentLows = lows.slice(-24);
  const recentHighs = highs.slice(-24);
  const swingSupport = roundPx(
    recentLows.length > 0 ? Math.min(...recentLows) : price * 0.99,
    price
  );
  const swingResistance = roundPx(
    recentHighs.length > 0 ? Math.max(...recentHighs) : price * 1.01,
    price
  );

  let score = 0;
  if (emaBias === 'CROSSOVER_UP') score += 28;
  else if (emaBias === 'BULLISH_STACK') score += 24;
  else if (emaBias === 'CROSSOVER_DOWN') score -= 28;
  else if (emaBias === 'BEARISH_STACK') score -= 24;

  if (price > ema9 && ema9 > ema21) score += 12;
  else if (price < ema9 && ema9 < ema21) score -= 12;

  if (rsi14 >= 55 && rsi14 <= 72) score += 18;
  else if (rsi14 < 34) score += 15;
  else if (rsi14 <= 45 && rsi14 >= 28) score -= 18;
  else if (rsi14 > 74) score -= 14;

  if (inst.changePct > 0.35) score += 10;
  else if (inst.changePct < -0.35) score -= 10;

  return {
    ema9,
    ema21,
    ema50,
    emaBias,
    rsi14,
    atr14,
    atrPct,
    swingSupport,
    swingResistance,
    trendScore: Math.max(-100, Math.min(100, score)),
  };
}

function buildDiagnostic(params: {
  candlesMtf: CandlestickTimeframeSignal[];
  isBullish: boolean;
  iv: number;
  daysToExpiry: number;
  reward1Pct: number;
  upcomingHolidays: Array<{ date: string; name: string }>;
  matchedCatalysts: AiCatalystFeedItem[];
  entryPrice: number;
  lotSize: number;
}): AiTradeDiagnostic {
  const targetBias = params.isBullish ? 'BULLISH' : 'BEARISH';
  const alignedCount = params.candlesMtf.filter((c) => c.bias === targetBias).length;
  const totalTf = Math.max(1, params.candlesMtf.length);
  const mtfAlignmentText = `${alignedCount}/${totalTf} TFs ${targetBias === 'BULLISH' ? 'Bullish' : 'Bearish'}`;

  const ivRegime: AiTradeDiagnostic['ivRegime'] =
    params.iv >= 22 ? 'HIGH_IV_SELL' : params.iv <= 14 ? 'LOW_IV_BUY' : 'BALANCED_IV';

  // Flat ₹40 roundtrip brokerage + statutory ~0.04% impact deducted from expected return
  const notional = Math.max(100, params.entryPrice * params.lotSize);
  const costPct = (40 / notional) * 100 + 0.05;
  const netExpectancyAfterCostsPct = Number(
    Math.max(0.1, params.reward1Pct - costPct).toFixed(2)
  );

  const warnings: string[] = [];
  if (params.daysToExpiry <= 2) {
    warnings.push(`Expiry gamma/theta sprint (${params.daysToExpiry}D left) — enforce strict SL`);
  }
  if (params.upcomingHolidays.length > 0 && params.daysToExpiry <= 4) {
    warnings.push(`Holiday gap risk (${params.upcomingHolidays[0].name} on ${params.upcomingHolidays[0].date})`);
  }
  if (
    params.matchedCatalysts.some(
      (c) => c.category === 'WORLD_WAR_GEO' || c.category === 'POLITICAL_BUDGET'
    )
  ) {
    warnings.push('Macro/Geopolitical headline volatility active — prefer defined-risk spreads');
  }

  const readinessLabel: AiTradeDiagnostic['readinessLabel'] =
    params.daysToExpiry <= 2
      ? 'CAUTION_EVENT_EXPIRY'
      : warnings.length > 0
      ? 'HIGH_VOLATILITY'
      : 'OPTIMAL';

  return {
    mtfAlignmentText,
    ivRegime,
    netExpectancyAfterCostsPct,
    warnings,
    readinessLabel,
  };
}

function selectMultiLegStrategyForContext(params: {
  mode: 'BULLISH_SPREAD' | 'BEARISH_SPREAD' | 'NEUTRAL_RANGE' | 'OTHERS_BREAKOUT';
  iv: number;
  isBullish: boolean;
  idxOffset: number;
}): OptionPayoffStrategyId {
  if (params.mode === 'BULLISH_SPREAD') {
    const bullishPool: OptionPayoffStrategyId[] = [
      'BULL_CALL_SPREAD',
      'BULL_PUT_SPREAD',
      'CALL_RATIO_BACK_SPREAD',
      'BULL_BUTTERFLY',
      'BULL_CONDOR',
      'RANGE_FORWARD',
      'LONG_CALENDAR_CALLS',
      'LONG_SYNTHETIC_FUTURE',
    ];
    return bullishPool[params.idxOffset % bullishPool.length];
  }
  if (params.mode === 'BEARISH_SPREAD') {
    const bearishPool: OptionPayoffStrategyId[] = [
      'BEAR_PUT_SPREAD',
      'BEAR_CALL_SPREAD',
      'PUT_RATIO_BACK_SPREAD',
      'BEAR_BUTTERFLY',
      'BEAR_CONDOR',
      'RISK_REVERSAL',
      'LONG_CALENDAR_PUTS',
      'SHORT_SYNTHETIC_FUTURE',
    ];
    return bearishPool[params.idxOffset % bearishPool.length];
  }
  if (params.mode === 'NEUTRAL_RANGE') {
    const neutralPool: OptionPayoffStrategyId[] =
      params.iv >= 18
        ? ['SHORT_IRON_CONDOR', 'IRON_BUTTERFLY', 'SHORT_STRANGLE', 'JADE_LIZARD']
        : ['SHORT_STRADDLE', 'BATMAN', 'DOUBLE_PLATEAU', 'REVERSE_JADE_LIZARD'];
    return neutralPool[params.idxOffset % neutralPool.length];
  }
  const othersPool: OptionPayoffStrategyId[] = params.isBullish
    ? ['STRAP', 'CALL_RATIO_SPREAD', 'LONG_STRADDLE', 'LONG_IRON_CONDOR']
    : ['STRIP', 'PUT_RATIO_SPREAD', 'LONG_STRANGLE', 'LONG_IRON_BUTTERFLY'];
  return othersPool[params.idxOffset % othersPool.length];
}

export async function generateAiTradeScan(
  deps: AiTradeEngineDeps,
  options?: {
    minMovePct?: number;
    preferredRatio?: AiTradeRiskRatio;
    forceRefresh?: boolean;
  }
): Promise<AiTradeScanSnapshot> {
  const minMovePct = Math.max(0.7, Math.min(15, Number(options?.minMovePct ?? 0.7)));
  const preferredRatio: AiTradeRiskRatio = options?.preferredRatio === '1:3' ? '1:3' : '1:2';
  const cacheKey = `${minMovePct.toFixed(2)}:${preferredRatio}`;

  if (!options?.forceRefresh) {
    const cached = scanCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
  }

  const allInstruments = deps.getInstruments();
  const algoTrades = deps.getAlgoTrades();
  const holidays = deps.getHolidays();
  const now = new Date();
  const anyMarketOpen = allInstruments.some((i) => isExchangeOpen(i.exchange, now, holidays));

  const [fiiDiiSnap, deepSnap, liqSnap, indiaVix, liveCatalysts] = await Promise.all([
    getLiveFiiDiiData(Boolean(options?.forceRefresh)),
    getInstitutionalDeepSnapshot(Boolean(options?.forceRefresh)),
    getLiquidityConvergenceSnapshot({
      instruments: allInstruments,
      algoTrades,
      forceRefresh: Boolean(options?.forceRefresh),
    }),
    deps.getIndiaVix().catch(() => 14.2),
    fetchLiveCatalystFeed(Boolean(options?.forceRefresh)),
  ]);

  const latestFiiRec = fiiDiiSnap.records[0] ?? null;
  const latestPartSess = deepSnap.participantSessions[0] ?? null;
  const fiiOiRow = latestPartSess?.openInterest.find((r) => r.clientType === 'FII') ?? null;
  const diiOiRow = latestPartSess?.openInterest.find((r) => r.clientType === 'DII') ?? null;
  const proOiRow = latestPartSess?.openInterest.find((r) => r.clientType === 'Pro') ?? null;
  const clientOiRow = latestPartSess?.openInterest.find((r) => r.clientType === 'Client') ?? null;

  const fiiNetCashCr = latestFiiRec?.fiiNetCr ?? fiiDiiSnap.summary.fiiNetTotalCr;
  const diiNetCashCr = latestFiiRec?.diiNetCr ?? fiiDiiSnap.summary.diiNetTotalCr;
  const combinedNetCashCr = Number((fiiNetCashCr + diiNetCashCr).toFixed(2));

  const fiiIdxLong = fiiOiRow?.futureIndexLong ?? 0;
  const fiiIdxShort = fiiOiRow?.futureIndexShort ?? 0;
  const fiiIdxNet = fiiOiRow?.futureIndexNet ?? fiiIdxLong - fiiIdxShort;
  const fiiLongShortRatioPct =
    fiiIdxLong + fiiIdxShort > 0
      ? Number(((fiiIdxLong / (fiiIdxLong + fiiIdxShort)) * 100).toFixed(1))
      : 50;

  const fiiStockNet = fiiOiRow?.futureStockNet ?? 0;
  const fiiCallLongMinusShort = fiiOiRow
    ? fiiOiRow.optionIndexCallLong - fiiOiRow.optionIndexCallShort
    : 0;
  const fiiPutLongMinusShort = fiiOiRow
    ? fiiOiRow.optionIndexPutLong - fiiOiRow.optionIndexPutShort
    : 0;

  let instCompositeScore = 0;
  if (fiiNetCashCr > 250) instCompositeScore += 25;
  else if (fiiNetCashCr < -250) instCompositeScore -= 20;
  if (diiNetCashCr > 500) instCompositeScore += 20;
  if (fiiLongShortRatioPct >= 56) instCompositeScore += 25;
  else if (fiiLongShortRatioPct <= 42) instCompositeScore -= 25;
  if (fiiStockNet > 25000) instCompositeScore += 15;
  else if (fiiStockNet < -25000) instCompositeScore -= 15;
  if (fiiCallLongMinusShort > 0) instCompositeScore += 10;
  if (fiiPutLongMinusShort > 100_000) instCompositeScore -= 10;

  const fiiTechnicalBias: AiTradeFiiDiiDossier['technicalBias'] =
    instCompositeScore >= 20
      ? 'BULLISH'
      : instCompositeScore <= -20
      ? 'BEARISH'
      : fiiNetCashCr < 0 && diiNetCashCr > Math.abs(fiiNetCashCr) * 0.75
      ? 'HEDGED'
      : 'NEUTRAL';

  const expiryAnchors = ['NIFTY50', 'BANKNIFTY', 'SENSEX', 'RELIANCE', 'MCXGOLD', 'USDINR'];
  const upcomingExpiries: AiTradeFiiDiiDossier['upcomingExpiries'] = [];
  for (const sym of expiryAnchors) {
    const inst = allInstruments.find((i) => i.symbol === sym);
    if (!inst) continue;
    const exps = getInstrumentExpiries(inst, now);
    if (exps[0]) {
      upcomingExpiries.push({
        symbol: sym,
        expiry: exps[0].value,
        daysToExpiry: exps[0].days,
        kind: exps[0].kind,
      });
    }
  }

  const todayYmd = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const upcomingHolidays = holidays
    .filter((h) => h.date >= todayYmd && h.marketAction !== 'OPEN_REGULAR')
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5)
    .map((h) => ({ date: h.date, name: h.name, exchanges: h.exchanges }));

  const topDemandZones = deepSnap.availableIndices
    .filter((idx) => idx.topDemandStrike !== null)
    .slice(0, 4)
    .map((idx) => ({
      symbol: idx.symbol,
      strike: idx.topDemandStrike!,
      valueCr: Number(idx.totalTradedValueCr.toFixed(1)),
    }));

  const topSupplyZones = deepSnap.availableIndices
    .filter((idx) => idx.topSupplyStrike !== null)
    .slice(0, 4)
    .map((idx) => ({
      symbol: idx.symbol,
      strike: idx.topSupplyStrike!,
      valueCr: Number(idx.totalTradedValueCr.toFixed(1)),
    }));

  const liqPickMap = new Map(liqSnap.picks.map((p) => [p.symbol, p]));
  const stockDealZoneMap = new Map(deepSnap.stockDealZones.map((d) => [d.symbol, d]));
  const deepStockMap = new Map(deepSnap.availableStocks.map((s) => [s.symbol, s]));
  const deepIndexMap = new Map(deepSnap.availableIndices.map((idx) => [idx.symbol, idx]));
  const mcCommMap = new Map(deepSnap.commodities.map((c) => [c.symbol, c]));

  const coreIndices = ['NIFTY50', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX'];
  const coreStocks = [
    'RELIANCE',
    'TCS',
    'HDFCBANK',
    'INFY',
    'ICICIBANK',
    'SBIN',
    'BHARTIARTL',
    'AXISBANK',
    'KOTAKBANK',
    'LT',
    'ITC',
    'TATAMOTORS',
  ];
  const coreCommodities = ['MCXGOLD', 'MCXSILVER', 'MCXCRUDEOIL', 'MCXNATGAS', 'MCXCOPPER'];
  const coreCurrencies = ['USDINR', 'EURINR', 'GBPINR', 'JPYINR'];

  const scanSymbols = Array.from(
    new Set([...coreIndices, ...coreStocks, ...coreCommodities, ...coreCurrencies])
  );
  const scanInstruments = scanSymbols
    .map((sym) => allInstruments.find((i) => i.symbol === sym))
    .filter((i): i is MarketInstrument => Boolean(i));

  // Fetch multi-timeframe candles (5m, 15m, 1H, 1D) & option chain per instrument
  const evaluated = await Promise.all(
    scanInstruments.map(async (inst) => {
      const [c5m, c15m, c1H, c1D, chain] = await Promise.all([
        deps.fetchCandles(inst, '5m', 40),
        deps.fetchCandles(inst, '15m', 65),
        deps.fetchCandles(inst, '1H', 45),
        deps.fetchCandles(inst, '1D', 35),
        deps.getOptionChain(inst),
      ]);
      const tech = analyzeCandles(inst, c15m);
      const candlesMtf: CandlestickTimeframeSignal[] = [
        detectCandlestickPattern(c5m, '5m'),
        detectCandlestickPattern(c15m, '15m'),
        detectCandlestickPattern(c1H, '1H'),
        detectCandlestickPattern(c1D, '1D'),
      ];
      return { inst, candles: c15m, candlesMtf, tech, chain };
    })
  );

  const niftyEval = evaluated.find((e) => e.inst.symbol === 'NIFTY50') ?? evaluated[0];

  const technicalSignals: string[] = [
    `FII Cash Net: ${fiiNetCashCr >= 0 ? '+' : ''}₹${fiiNetCashCr.toLocaleString('en-IN')} Cr | DII Cash Net: ${diiNetCashCr >= 0 ? '+' : ''}₹${diiNetCashCr.toLocaleString('en-IN')} Cr (${fiiDiiSnap.summary.flowRegime.replace(/_/g, ' ')})`,
    `FII Index Futures Net: ${fiiIdxNet >= 0 ? '+' : ''}${fiiIdxNet.toLocaleString('en-IN')} contracts (${fiiLongShortRatioPct}% Long Ratio)`,
    `FII Stock Futures Net: ${fiiStockNet >= 0 ? '+' : ''}${fiiStockNet.toLocaleString('en-IN')} contracts | Index Option Skew: ${(fiiCallLongMinusShort - fiiPutLongMinusShort).toLocaleString('en-IN')}`,
    `NIFTY50 ₹${niftyEval.inst.price.toLocaleString('en-IN')} · RSI ${niftyEval.tech.rsi14} · 15m: ${niftyEval.candlesMtf[1]?.pattern} · 1D: ${niftyEval.candlesMtf[3]?.pattern}`,
    `Live Macro & Corporate News Catalysts: ${liveCatalysts.items.length} tracked across Political/Budget, World/War, Results & Corporate Actions`,
  ];

  const setups: AiTradeSetup[] = [];
  const nowIso = new Date().toISOString();

  const resolveFiiAlignment = (
    sym: string,
    isBullishTrade: boolean,
    assetClass: MarketInstrument['assetClass']
  ): { tag: FiiDiiAlignmentTag; note: string; bonusScore: number } => {
    const dealZone = stockDealZoneMap.get(sym);
    const deepStk = deepStockMap.get(sym);
    const deepIdx = deepIndexMap.get(sym);
    const commFlow = mcCommMap.get(sym);

    if (dealZone && Math.abs(dealZone.netValueCr) > 0) {
      const instBuyBias = dealZone.netValueCr > 0;
      if (instBuyBias === isBullishTrade) {
        return {
          tag: dealZone.fiiCount > 0 && dealZone.diiCount > 0 ? 'DUAL_INSTITUTIONAL' : 'FII_ALIGNED',
          note: `Institutional ${dealZone.netValueCr > 0 ? 'Net Buy' : 'Net Sell'} ₹${Math.abs(dealZone.netValueCr).toFixed(1)} Cr (${dealZone.fiiCount} FII, ${dealZone.diiCount} DII deals)`,
          bonusScore: 14,
        };
      }
    }
    if (deepStk) {
      const stkBull =
        deepStk.futuresBuildup === 'LONG_BUILDUP' || deepStk.futuresBuildup === 'SHORT_COVERING';
      if (stkBull === isBullishTrade && fiiStockNet > 0 === isBullishTrade) {
        return {
          tag: 'FII_ALIGNED',
          note: `${deepStk.futuresBuildup.replace(/_/g, ' ')} · Stock Fut OI Chg ${deepStk.futuresOIChange >= 0 ? '+' : ''}${deepStk.futuresOIChange.toLocaleString('en-IN')} · FII Stock Fut ${fiiStockNet >= 0 ? '+' : ''}${fiiStockNet.toLocaleString('en-IN')}`,
          bonusScore: 12,
        };
      }
    }
    if (deepIdx && assetClass === 'INDICES') {
      const fiiAligned =
        (isBullishTrade && (fiiLongShortRatioPct >= 50 || diiNetCashCr > 600)) ||
        (!isBullishTrade && fiiLongShortRatioPct < 48);
      return {
        tag: fiiAligned
          ? fiiNetCashCr < 0 && diiNetCashCr > 0 && isBullishTrade
            ? 'DII_SUPPORTED'
            : 'FII_ALIGNED'
          : 'CONTRARIAN_HEDGE',
        note: `FII Idx Fut ${fiiLongShortRatioPct}% Long · Demand ${deepIdx.topDemandStrike ?? 'N/A'} / Supply ${deepIdx.topSupplyStrike ?? 'N/A'}`,
        bonusScore: fiiAligned ? 11 : 4,
      };
    }
    if (commFlow && assetClass === 'COMMODITIES') {
      return {
        tag: 'PRO_FLOW',
        note: `MCX ${commFlow.buildup.replace(/_/g, ' ')} · Buy/Sell ${commFlow.buySellRatio.toFixed(2)}x · OI ${commFlow.oiChangePct >= 0 ? '+' : ''}${commFlow.oiChangePct.toFixed(1)}%`,
        bonusScore: 10,
      };
    }
    if (isBullishTrade && diiNetCashCr > 400) {
      return {
        tag: fiiNetCashCr > 0 ? 'DUAL_INSTITUTIONAL' : 'DII_SUPPORTED',
        note: `DII Support +₹${diiNetCashCr.toLocaleString('en-IN')} Cr vs FII ${fiiNetCashCr >= 0 ? '+' : ''}₹${fiiNetCashCr.toLocaleString('en-IN')} Cr`,
        bonusScore: 8,
      };
    }
    return {
      tag: fiiLongShortRatioPct < 46 && !isBullishTrade ? 'FII_ALIGNED' : 'CONTRARIAN_HEDGE',
      note: `FII Long/Short ${fiiLongShortRatioPct}% · Pro Deriv ${proOiRow ? (proOiRow.totalNetContracts >= 0 ? '+' : '') + proOiRow.totalNetContracts.toLocaleString('en-IN') : 'Balanced'}`,
      bonusScore: 5,
    };
  };

  // Match live catalysts (news, results, dividends/buybacks/bonus/split, contracts, political/budget, world/war) per symbol
  const getCatalystsForSymbol = (baseSym: string, assetClass: MarketInstrument['assetClass']): AiCatalystFeedItem[] => {
    const direct = liveCatalysts.items.filter((c) => c.relatedSymbols.includes(baseSym));
    const macro = liveCatalysts.items.filter(
      (c) =>
        (c.category === 'POLITICAL_BUDGET' || c.category === 'WORLD_WAR_GEO') &&
        !direct.some((d) => d.id === c.id)
    );
    const corp = liveCatalysts.items.filter(
      (c) =>
        (c.category === 'DIVIDEND_BUYBACK_BONUS_SPLIT' ||
          c.category === 'RESULTS_EARNINGS' ||
          c.category === 'CONTRACT_EVENT') &&
        !direct.some((d) => d.id === c.id)
    );
    if (assetClass === 'STOCKS') {
      return [...direct.slice(0, 2), ...corp.slice(0, 1), ...macro.slice(0, 1)].slice(0, 3);
    }
    return [...direct.slice(0, 2), ...macro.slice(0, 2)].slice(0, 3);
  };

  const buildReasonsForSetup = (params: {
    baseSym: string;
    fiiInfo: { note: string };
    candlesMtf: CandlestickTimeframeSignal[];
    chain: OptionChainSnapshot;
    tech: TechnicalAnalysisSummary;
    matchedCatalysts: AiCatalystFeedItem[];
    isBullish: boolean;
    strategyName: string;
  }): { reasons: AiTradeReasonFactor[]; whySelectedSummary: string } => {
    const reasons: AiTradeReasonFactor[] = [];

    // 1. FII / DII Reason
    reasons.push({
      category: 'FII_DII',
      label: 'FII / DII Flow',
      bias: fiiTechnicalBias === 'BEARISH' ? 'BEARISH' : 'BULLISH',
      detail: params.fiiInfo.note,
    });

    // 2. Multi-Timeframe Candlestick Formation Reason
    const candleSummary = params.candlesMtf
      .map((c) => `${c.timeframe}: ${c.pattern}`)
      .join(' · ');
    const targetBias = params.isBullish ? 'BULLISH' : 'BEARISH';
    const strongPattern =
      params.candlesMtf.find((c) => c.bias === targetBias && c.strength >= 2) ??
      params.candlesMtf[1] ??
      params.candlesMtf[0];
    reasons.push({
      category: 'CANDLESTICK_MTF',
      label: `${strongPattern.timeframe} ${strongPattern.pattern}`,
      bias: strongPattern.bias,
      detail: candleSummary,
    });

    // 3. Live News / Political / World War / Budget / Results / Dividend / Buyback / Bonus / Split / Contract Reasons
    for (const cat of params.matchedCatalysts.slice(0, 2)) {
      reasons.push({
        category: cat.category,
        label: cat.categoryLabel,
        bias: cat.impactBias,
        detail: `${cat.headline} (${cat.source})`,
      });
    }

    // 4. Option Chain OI / PCR Reason
    reasons.push({
      category: 'OPTION_OI_PCR',
      label: `PCR ${params.chain.pcr} · IV ${params.chain.atmIV.toFixed(1)}%`,
      bias: params.chain.pcr >= 1.1 ? 'BULLISH' : params.chain.pcr <= 0.8 ? 'BEARISH' : 'NEUTRAL',
      detail: `Max Pain ${params.chain.maxPain} · EMA9 ${params.tech.ema9} vs EMA21 ${params.tech.ema21} · RSI ${params.tech.rsi14}`,
    });

    const leadNews = params.matchedCatalysts[0]
      ? ` + ${params.matchedCatalysts[0].categoryLabel}: "${params.matchedCatalysts[0].headline.slice(0, 88)}"`
      : '';
    const whySelectedSummary = `AI chose [${params.strategyName}] due to ${strongPattern.timeframe} ${strongPattern.pattern}, ${params.fiiInfo.note}, and Option PCR ${params.chain.pcr}${leadNews}.`;

    return { reasons, whySelectedSummary };
  };

  let strategyRotationCounter = 0;

  for (const item of evaluated) {
    const { inst, candlesMtf, tech, chain } = item;
    const baseSym = getBaseUnderlyingSymbol(inst.symbol);
    const liqPick = liqPickMap.get(baseSym);
    const expList = getInstrumentExpiries(inst, now);
    const firstExp = expList[0];
    const expiry = chain.expiry || firstExp?.value || 'CURRENT';
    const daysToExpiry = Math.max(1, chain.daysToExpiry || firstExp?.days || 5);
    const matchedCatalysts = getCatalystsForSymbol(baseSym, inst.assetClass);

    const atmIdx = chain.rows.findIndex((r) => r.isATM);
    const resolvedAtmIdx = atmIdx >= 0 ? atmIdx : Math.floor(chain.rows.length / 2);
    const atmRow = chain.rows[resolvedAtmIdx];
    const otmCallRow = chain.rows[Math.min(chain.rows.length - 1, resolvedAtmIdx + 1)] ?? atmRow;
    const otmPutRow = chain.rows[Math.max(0, resolvedAtmIdx - 1)] ?? atmRow;
    const hedgeCallShortRow = chain.rows[Math.min(chain.rows.length - 1, resolvedAtmIdx + 2)] ?? otmCallRow;
    const hedgePutShortRow = chain.rows[Math.max(0, resolvedAtmIdx - 2)] ?? otmPutRow;

    let dirScore = tech.trendScore;
    for (const c of candlesMtf) {
      if (c.bias === 'BULLISH') dirScore += c.strength * 4;
      else if (c.bias === 'BEARISH') dirScore -= c.strength * 4;
    }
    if (chain.pcr >= 1.15) dirScore += 14;
    else if (chain.pcr <= 0.78) dirScore -= 14;
    if (liqPick) dirScore += liqPick.direction === 'BULLISH' ? 16 : -16;
    if (fiiTechnicalBias === 'BULLISH') dirScore += 8;
    else if (fiiTechnicalBias === 'BEARISH') dirScore -= 8;

    const isBullish = dirScore >= 0;
    const lotSize = Math.max(1, inst.lotSize || 1);
    const fiiInfo = resolveFiiAlignment(baseSym, isBullish, inst.assetClass);
    const rawConf = Math.round(
      Math.max(58, Math.min(96, 62 + Math.abs(dirScore) * 0.32 + fiiInfo.bonusScore * 0.5))
    );

    const liqBiasLabel = liqPick
      ? `${liqPick.sector} · ${liqPick.buildupLabel} (${liqPick.buyRatioPct}% Buy)`
      : inst.sector || inst.exchange;

    const optionSegment: Exclude<AiTradeSegment, 'ALL'> =
      inst.assetClass === 'INDICES'
        ? 'INDICES_OPTIONS'
        : inst.assetClass === 'COMMODITIES'
        ? 'COMMODITY_OPTIONS'
        : inst.assetClass === 'CURRENCY'
        ? 'CURRENCY'
        : 'STOCK_OPTIONS';

    const optExchange =
      inst.exchange === 'BSE'
        ? 'BSE'
        : inst.exchange === 'MCX'
        ? 'MCX'
        : inst.exchange === 'NSE-CDS'
        ? 'NSE-CDS'
        : 'NFO';

    // 1. PRIMARY DIRECTIONAL OPTION (BUY_CALL or BUY_PUT from 36 Strategies)
    if (atmRow) {
      const optType: 'CE' | 'PE' = isBullish ? 'CE' : 'PE';
      const stratId: OptionPayoffStrategyId = isBullish ? 'BUY_CALL' : 'BUY_PUT';
      const stratDef = OPTION_PAYOFF_STRATEGY_MAP[stratId];
      const sideObj = optType === 'CE' ? atmRow.call : atmRow.put;
      const optEntry = Math.max(inst.assetClass === 'CURRENCY' ? 0.08 : 2, sideObj.ltp);

      const deltaAbs = Math.max(0.32, Math.min(0.65, Math.abs(sideObj.delta || 0.48)));
      const derivedOptAtr = Math.max(optEntry * 0.08, tech.atr14 * deltaAbs * 1.15);

      const levels = buildDirectionalLevels({
        entryPrice: optEntry,
        direction: 'BUY',
        atr: derivedOptAtr,
        swingSupport: optEntry * 0.85,
        swingResistance: optEntry * 1.35,
        minMovePct: Math.max(minMovePct, 12),
        maxSlPctCap: inst.assetClass === 'CURRENCY' ? 24 : 22,
        minSlPctFloor: Math.max(6.5, minMovePct),
      });

      const reasonMeta = buildReasonsForSetup({
        baseSym,
        fiiInfo,
        candlesMtf,
        chain,
        tech,
        matchedCatalysts,
        isBullish,
        strategyName: stratDef.name,
      });

      const optHorizon = resolveHorizonMeta(
        daysToExpiry <= 10 ? 'WEEKLY' : 'SHORT_TERM',
        daysToExpiry <= 10 ? `${daysToExpiry}D Weekly Expiry` : `1–4 Weeks (${daysToExpiry}D)`
      );

      setups.push({
        id: `ai-opt-${baseSym}-${atmRow.strike}-${optType}`,
        symbol: baseSym,
        underlying: baseSym,
        displayContract: `${baseSym} ${atmRow.strike} ${optType}`,
        contractSymbol: sideObj.contractSymbol,
        segment: optionSegment,
        segmentLabel: resolveSegmentLabel(optionSegment),
        exchange: optExchange,
        tradeStyle: optType === 'CE' ? 'CALL' : 'PUT',
        ...optHorizon,
        strategyPayoffId: stratDef.id,
        strategyCategory: stratDef.category,
        strategyName: stratDef.name,
        action: 'BUY',
        optionType: optType,
        strike: atmRow.strike,
        expiry,
        daysToExpiry,
        lotSize,
        spotPrice: inst.price,
        entryPrice: roundPx(optEntry, optEntry),
        stopLossPrice: levels.stopLossPrice,
        target1Price: levels.target1Price,
        target2Price: levels.target2Price,
        preferredRatio,
        riskPct: levels.riskPct,
        reward1Pct: levels.reward1Pct,
        reward2Pct: levels.reward2Pct,
        minSlPoints: levels.minSlPoints,
        target1Points: levels.target1Points,
        target2Points: levels.target2Points,
        minRiskINR: Number((levels.minSlPoints * lotSize).toFixed(0)),
        maxProfit1to2INR: Number((levels.target1Points * lotSize).toFixed(0)),
        maxProfit1to3INR: Number((levels.target2Points * lotSize).toFixed(0)),
        confidenceScore: rawConf,
        rsi14: tech.rsi14,
        ema9: tech.ema9,
        ema21: tech.ema21,
        ema50: tech.ema50,
        emaBias: tech.emaBias,
        atr14: tech.atr14,
        atrPct: tech.atrPct,
        pcr: chain.pcr,
        iv: sideObj.iv || chain.atmIV,
        maxPain: chain.maxPain,
        supportZone: tech.swingSupport,
        resistanceZone: tech.swingResistance,
        buildupLabel: liqPick?.buildupLabel ?? (isBullish ? 'LONG BUILDUP' : 'SHORT BUILDUP'),
        liquidityBias: liqBiasLabel,
        fiiDiiAlignment: fiiInfo.tag,
        fiiDiiNote: fiiInfo.note,
        hedgeLegSummary: null,
        technicalRationale: `${tech.emaBias.replace(/_/g, ' ')} on 15m, RSI(14) ${tech.rsi14}, PCR ${chain.pcr}, IV ${(sideObj.iv || chain.atmIV).toFixed(1)}%. Spot Support ${tech.swingSupport} / Resistance ${tech.swingResistance}.`,
        whySelectedSummary: reasonMeta.whySelectedSummary,
        reasons: reasonMeta.reasons,
        candlestickSignals: candlesMtf,
        diagnostic: buildDiagnostic({
          candlesMtf,
          isBullish,
          iv: sideObj.iv || chain.atmIV,
          daysToExpiry,
          reward1Pct: levels.reward1Pct,
          upcomingHolidays,
          matchedCatalysts,
          entryPrice: roundPx(optEntry, optEntry),
          lotSize,
        }),
        aiDeepResearchThesis: null,
        invalidationTrigger: `Underlying closes ${isBullish ? 'below' : 'above'} ${isBullish ? tech.swingSupport : tech.swingResistance} or premium hits SL ${levels.stopLossPrice}.`,
        generatedAt: nowIso,
      });

      // 2. OPTION WRITING SETUP (SELL_PUT or SELL_CALL from 36 Strategies)
      if (
        (inst.assetClass === 'INDICES' ||
          inst.symbol === 'RELIANCE' ||
          inst.symbol === 'HDFCBANK' ||
          inst.symbol === 'ICICIBANK' ||
          inst.symbol === 'MCXGOLD' ||
          inst.symbol === 'USDINR') &&
        otmPutRow &&
        otmCallRow
      ) {
        const sellOptType: 'CE' | 'PE' = isBullish ? 'PE' : 'CE';
        const sellStratDef = OPTION_PAYOFF_STRATEGY_MAP[sellOptType === 'PE' ? 'SELL_PUT' : 'SELL_CALL'];
        const wallRow = isBullish ? otmPutRow : otmCallRow;
        const sellSideObj = sellOptType === 'PE' ? wallRow.put : wallRow.call;
        const sellEntry = Math.max(inst.assetClass === 'CURRENCY' ? 0.06 : 3, sellSideObj.ltp);

        const sellLevels = buildDirectionalLevels({
          entryPrice: sellEntry,
          direction: 'SELL',
          atr: Math.max(sellEntry * 0.09, tech.atr14 * 0.35),
          swingSupport: sellEntry * 0.4,
          swingResistance: sellEntry * 1.25,
          minMovePct: Math.max(minMovePct, 18),
          maxSlPctCap: 25,
          minSlPctFloor: 10,
        });

        const sellReasons = buildReasonsForSetup({
          baseSym,
          fiiInfo,
          candlesMtf,
          chain,
          tech,
          matchedCatalysts,
          isBullish,
          strategyName: sellStratDef.name,
        });

        const sellHorizon = resolveHorizonMeta(
          daysToExpiry <= 10 ? 'WEEKLY' : 'SHORT_TERM',
          daysToExpiry <= 10 ? `${daysToExpiry}D Weekly Theta` : `1–4 Weeks (${daysToExpiry}D)`
        );

        setups.push({
          id: `ai-sell-${baseSym}-${wallRow.strike}-${sellOptType}`,
          symbol: baseSym,
          underlying: baseSym,
          displayContract: `SELL ${baseSym} ${wallRow.strike} ${sellOptType}`,
          contractSymbol: sellSideObj.contractSymbol,
          segment: optionSegment,
          segmentLabel: resolveSegmentLabel(optionSegment),
          exchange: optExchange,
          tradeStyle: 'SELL',
          ...sellHorizon,
          strategyPayoffId: sellStratDef.id,
          strategyCategory: sellStratDef.category,
          strategyName: sellStratDef.name,
          action: 'SELL',
          optionType: sellOptType,
          strike: wallRow.strike,
          expiry,
          daysToExpiry,
          lotSize,
          spotPrice: inst.price,
          entryPrice: roundPx(sellEntry, sellEntry),
          stopLossPrice: sellLevels.stopLossPrice,
          target1Price: sellLevels.target1Price,
          target2Price: sellLevels.target2Price,
          preferredRatio,
          riskPct: sellLevels.riskPct,
          reward1Pct: sellLevels.reward1Pct,
          reward2Pct: sellLevels.reward2Pct,
          minSlPoints: sellLevels.minSlPoints,
          target1Points: sellLevels.target1Points,
          target2Points: sellLevels.target2Points,
          minRiskINR: Number((sellLevels.minSlPoints * lotSize).toFixed(0)),
          maxProfit1to2INR: Number((sellLevels.target1Points * lotSize).toFixed(0)),
          maxProfit1to3INR: Number((sellLevels.target2Points * lotSize).toFixed(0)),
          confidenceScore: Math.max(60, rawConf - 2),
          rsi14: tech.rsi14,
          ema9: tech.ema9,
          ema21: tech.ema21,
          ema50: tech.ema50,
          emaBias: tech.emaBias,
          atr14: tech.atr14,
          atrPct: tech.atrPct,
          pcr: chain.pcr,
          iv: sellSideObj.iv || chain.atmIV,
          maxPain: chain.maxPain,
          supportZone: tech.swingSupport,
          resistanceZone: tech.swingResistance,
          buildupLabel: `${sellOptType} WRITING WALL`,
          liquidityBias: liqBiasLabel,
          fiiDiiAlignment: fiiInfo.tag,
          fiiDiiNote: fiiInfo.note,
          hedgeLegSummary: `Write ${wallRow.strike} ${sellOptType} @ ₹${roundPx(sellEntry, sellEntry)} · Theta Decay + Wall Defense (${daysToExpiry}D)`,
          technicalRationale: `OTM ${sellOptType} Short harvests theta decay toward Max Pain ${chain.maxPain} with OI ${(sellSideObj.oi / 1000).toFixed(0)}k & PCR ${chain.pcr}.`,
          whySelectedSummary: sellReasons.whySelectedSummary,
          reasons: sellReasons.reasons,
          candlestickSignals: candlesMtf,
          diagnostic: buildDiagnostic({
            candlesMtf,
            isBullish,
            iv: sellSideObj.iv || chain.atmIV,
            daysToExpiry,
            reward1Pct: sellLevels.reward1Pct,
            upcomingHolidays,
            matchedCatalysts,
            entryPrice: roundPx(sellEntry, sellEntry),
            lotSize,
          }),
          aiDeepResearchThesis: null,
          invalidationTrigger: `Spot crosses ${wallRow.strike} against short strike or premium hits SL ${sellLevels.stopLossPrice}.`,
          generatedAt: nowIso,
        });
      }

      // 3. MULTI-LEG STRATEGIES ACROSS BULLISH / BEARISH / NEUTRAL / OTHERS (Using all 36 Strategy Templates!)
      if (
        (inst.assetClass === 'INDICES' ||
          inst.symbol === 'RELIANCE' ||
          inst.symbol === 'HDFCBANK' ||
          inst.symbol === 'ICICIBANK' ||
          inst.symbol === 'MCXGOLD' ||
          inst.symbol === 'USDINR') &&
        otmCallRow &&
        hedgeCallShortRow &&
        otmPutRow &&
        hedgePutShortRow
      ) {
        // Directional 36-strategy hedge (Bullish or Bearish spread/butterfly/condor/calendar/ratio)
        const dirStratId = selectMultiLegStrategyForContext({
          mode: isBullish ? 'BULLISH_SPREAD' : 'BEARISH_SPREAD',
          iv: chain.atmIV,
          isBullish,
          idxOffset: strategyRotationCounter,
        });
        const dirStratDef = OPTION_PAYOFF_STRATEGY_MAP[dirStratId];
        const longLeg = isBullish ? atmRow.call : atmRow.put;
        const shortLeg = isBullish ? hedgeCallShortRow.call : hedgePutShortRow.put;
        const shortStrike = isBullish ? hedgeCallShortRow.strike : hedgePutShortRow.strike;
        const netDebit = Math.max(
          inst.assetClass === 'CURRENCY' ? 0.04 : 1.5,
          roundPx(longLeg.ltp - shortLeg.ltp * 0.68, longLeg.ltp)
        );
        const dirHedgeLevels = buildDirectionalLevels({
          entryPrice: netDebit,
          direction: 'BUY',
          atr: netDebit * 0.3,
          swingSupport: netDebit * 0.82,
          swingResistance: netDebit * 1.65,
          minMovePct: Math.max(minMovePct, 14),
          maxSlPctCap: 25,
          minSlPctFloor: 10,
        });
        const dirReasons = buildReasonsForSetup({
          baseSym,
          fiiInfo,
          candlesMtf,
          chain,
          tech,
          matchedCatalysts,
          isBullish,
          strategyName: dirStratDef.name,
        });

        const dirHedgeHorizon = resolveHorizonMeta(
          daysToExpiry <= 10 ? 'WEEKLY' : 'SHORT_TERM',
          daysToExpiry <= 10 ? `${daysToExpiry}D Weekly Spread` : `1–4 Weeks (${daysToExpiry}D)`
        );

        setups.push({
          id: `ai-strat-${baseSym}-${dirStratDef.id}`,
          symbol: baseSym,
          underlying: baseSym,
          displayContract: `${baseSym} · ${dirStratDef.name}`,
          contractSymbol: longLeg.contractSymbol,
          segment: 'HEDGING',
          segmentLabel: `${dirStratDef.category} Multi-Leg Hedge`,
          exchange: optExchange,
          tradeStyle: 'HEDGING',
          ...dirHedgeHorizon,
          strategyPayoffId: dirStratDef.id,
          strategyCategory: dirStratDef.category,
          strategyName: dirStratDef.name,
          action: 'BUY',
          optionType: isBullish ? 'CE' : 'PE',
          strike: atmRow.strike,
          expiry,
          daysToExpiry,
          lotSize,
          spotPrice: inst.price,
          entryPrice: netDebit,
          stopLossPrice: dirHedgeLevels.stopLossPrice,
          target1Price: dirHedgeLevels.target1Price,
          target2Price: dirHedgeLevels.target2Price,
          preferredRatio,
          riskPct: dirHedgeLevels.riskPct,
          reward1Pct: dirHedgeLevels.reward1Pct,
          reward2Pct: dirHedgeLevels.reward2Pct,
          minSlPoints: dirHedgeLevels.minSlPoints,
          target1Points: dirHedgeLevels.target1Points,
          target2Points: dirHedgeLevels.target2Points,
          minRiskINR: Number((dirHedgeLevels.minSlPoints * lotSize).toFixed(0)),
          maxProfit1to2INR: Number((dirHedgeLevels.target1Points * lotSize).toFixed(0)),
          maxProfit1to3INR: Number((dirHedgeLevels.target2Points * lotSize).toFixed(0)),
          confidenceScore: Math.min(96, rawConf + 4),
          rsi14: tech.rsi14,
          ema9: tech.ema9,
          ema21: tech.ema21,
          ema50: tech.ema50,
          emaBias: tech.emaBias,
          atr14: tech.atr14,
          atrPct: tech.atrPct,
          pcr: chain.pcr,
          iv: chain.atmIV,
          maxPain: chain.maxPain,
          supportZone: tech.swingSupport,
          resistanceZone: tech.swingResistance,
          buildupLabel: `${dirStratDef.category} PAYOFF`,
          liquidityBias: liqBiasLabel,
          fiiDiiAlignment: fiiInfo.tag,
          fiiDiiNote: fiiInfo.note,
          hedgeLegSummary: `${dirStratDef.shortDesc} · Anchor ${atmRow.strike} ↔ ${shortStrike} · Net Debit ₹${netDebit}`,
          technicalRationale: `Defined-risk ${dirStratDef.name} caps overnight gap risk while targeting 1:2 / 1:3 expansion into ${expiry}.`,
          whySelectedSummary: dirReasons.whySelectedSummary,
          reasons: dirReasons.reasons,
          candlestickSignals: candlesMtf,
          diagnostic: buildDiagnostic({
            candlesMtf,
            isBullish,
            iv: chain.atmIV,
            daysToExpiry,
            reward1Pct: dirHedgeLevels.reward1Pct,
            upcomingHolidays,
            matchedCatalysts,
            entryPrice: netDebit,
            lotSize,
          }),
          aiDeepResearchThesis: null,
          invalidationTrigger: `Close multi-leg spread below SL ${dirHedgeLevels.stopLossPrice}.`,
          generatedAt: nowIso,
        });

        // NEUTRAL & OTHERS 36-Strategy Setups on Benchmark Indices & Key Leaders
        if (inst.assetClass === 'INDICES' || inst.symbol === 'RELIANCE' || inst.symbol === 'MCXGOLD') {
          const modesToEmit: Array<'NEUTRAL_RANGE' | 'OTHERS_BREAKOUT'> = [
            'NEUTRAL_RANGE',
            'OTHERS_BREAKOUT',
          ];
          for (const m of modesToEmit) {
            const neuOrOtherId = selectMultiLegStrategyForContext({
              mode: m,
              iv: chain.atmIV,
              isBullish,
              idxOffset: strategyRotationCounter,
            });
            const nDef = OPTION_PAYOFF_STRATEGY_MAP[neuOrOtherId];
            const straddleCost = roundPx(atmRow.call.ltp + atmRow.put.ltp, atmRow.call.ltp);
            const wingCredit = roundPx(
              (hedgeCallShortRow.call.ltp + hedgePutShortRow.put.ltp) * 0.55,
              atmRow.call.ltp
            );
            const netStructEntry = Math.max(
              inst.assetClass === 'CURRENCY' ? 0.08 : 3,
              nDef.category === 'NEUTRAL'
                ? roundPx(Math.max(4, straddleCost - wingCredit), straddleCost)
                : straddleCost
            );
            const structAction: 'BUY' | 'SELL' = nDef.category === 'NEUTRAL' ? 'SELL' : 'BUY';
            const structLevels = buildDirectionalLevels({
              entryPrice: netStructEntry,
              direction: structAction,
              atr: netStructEntry * 0.24,
              swingSupport: netStructEntry * 0.72,
              swingResistance: netStructEntry * 1.4,
              minMovePct: Math.max(minMovePct, 14),
              maxSlPctCap: 25,
              minSlPctFloor: 10,
            });
            const nReasons = buildReasonsForSetup({
              baseSym,
              fiiInfo,
              candlesMtf,
              chain,
              tech,
              matchedCatalysts,
              isBullish,
              strategyName: nDef.name,
            });

            const structHorizon = resolveHorizonMeta(
              daysToExpiry <= 10 ? 'WEEKLY' : 'SHORT_TERM',
              daysToExpiry <= 10 ? `${daysToExpiry}D Weekly Payoff` : `1–4 Weeks (${daysToExpiry}D)`
            );

            setups.push({
              id: `ai-strat-${baseSym}-${nDef.id}`,
              symbol: baseSym,
              underlying: baseSym,
              displayContract: `${baseSym} · ${nDef.name}`,
              contractSymbol: atmRow.call.contractSymbol,
              segment: 'HEDGING',
              segmentLabel: `${nDef.category} 36-Strategy Setup`,
              exchange: optExchange,
              tradeStyle: nDef.category === 'NEUTRAL' ? 'SELL' : 'HEDGING',
              ...structHorizon,
              strategyPayoffId: nDef.id,
              strategyCategory: nDef.category,
              strategyName: nDef.name,
              action: structAction,
              optionType: 'CE',
              strike: atmRow.strike,
              expiry,
              daysToExpiry,
              lotSize,
              spotPrice: inst.price,
              entryPrice: netStructEntry,
              stopLossPrice: structLevels.stopLossPrice,
              target1Price: structLevels.target1Price,
              target2Price: structLevels.target2Price,
              preferredRatio,
              riskPct: structLevels.riskPct,
              reward1Pct: structLevels.reward1Pct,
              reward2Pct: structLevels.reward2Pct,
              minSlPoints: structLevels.minSlPoints,
              target1Points: structLevels.target1Points,
              target2Points: structLevels.target2Points,
              minRiskINR: Number((structLevels.minSlPoints * lotSize).toFixed(0)),
              maxProfit1to2INR: Number((structLevels.target1Points * lotSize).toFixed(0)),
              maxProfit1to3INR: Number((structLevels.target2Points * lotSize).toFixed(0)),
              confidenceScore: Math.min(94, rawConf + (m === 'NEUTRAL_RANGE' ? 1 : 0)),
              rsi14: tech.rsi14,
              ema9: tech.ema9,
              ema21: tech.ema21,
              ema50: tech.ema50,
              emaBias: tech.emaBias,
              atr14: tech.atr14,
              atrPct: tech.atrPct,
              pcr: chain.pcr,
              iv: chain.atmIV,
              maxPain: chain.maxPain,
              supportZone: tech.swingSupport,
              resistanceZone: tech.swingResistance,
              buildupLabel:
                nDef.category === 'NEUTRAL' ? 'THETA RANGE HARVEST' : 'VOLATILITY EXPANSION',
              liquidityBias: liqBiasLabel,
              fiiDiiAlignment: fiiInfo.tag,
              fiiDiiNote: fiiInfo.note,
              hedgeLegSummary: `${nDef.shortDesc} · Center Strike ${atmRow.strike} (Max Pain ${chain.maxPain})`,
              technicalRationale:
                nDef.category === 'NEUTRAL'
                  ? `Rangebound consolidation around Max Pain ${chain.maxPain} with IV ${chain.atmIV.toFixed(1)}% favors ${nDef.name} theta decay.`
                  : `Event / macro volatility catalyst with ${tech.atrPct}% ATR favors ${nDef.name} breakout payoff.`,
              whySelectedSummary: nReasons.whySelectedSummary,
              reasons: nReasons.reasons,
              candlestickSignals: candlesMtf,
              diagnostic: buildDiagnostic({
                candlesMtf,
                isBullish,
                iv: chain.atmIV,
                daysToExpiry,
                reward1Pct: structLevels.reward1Pct,
                upcomingHolidays,
                matchedCatalysts,
                entryPrice: netStructEntry,
                lotSize,
              }),
              aiDeepResearchThesis: null,
              invalidationTrigger:
                nDef.category === 'NEUTRAL'
                  ? `Breakout beyond ${hedgePutShortRow.strike}–${hedgeCallShortRow.strike} wings or SL ${structLevels.stopLossPrice}.`
                  : `IV crush without directional follow-through hitting SL ${structLevels.stopLossPrice}.`,
              generatedAt: nowIso,
            });
          }
        }
        strategyRotationCounter += 1;
      }
    }

    // 4. FUTURES (FUT) SETUP
    const futSym = getFuturesSymbol(baseSym);
    const futInst =
      allInstruments.find((i) => i.symbol === futSym) ??
      (!isNonTradableSpotIndex(inst) &&
      (inst.assetClass === 'COMMODITIES' || inst.contractType === 'FUTURES')
        ? inst
        : null);

    if (futInst) {
      const futStratDef =
        OPTION_PAYOFF_STRATEGY_MAP[isBullish ? 'LONG_SYNTHETIC_FUTURE' : 'SHORT_SYNTHETIC_FUTURE'];
      const futLevels = buildDirectionalLevels({
        entryPrice: futInst.price,
        direction: isBullish ? 'BUY' : 'SELL',
        atr: tech.atr14,
        swingSupport: tech.swingSupport,
        swingResistance: tech.swingResistance,
        minMovePct,
        maxSlPctCap: inst.assetClass === 'CURRENCY' ? 1.1 : 2.1,
        minSlPctFloor: Math.max(0.35, minMovePct / 2),
      });
      const futLot = Math.max(1, futInst.lotSize || lotSize);
      const futReasons = buildReasonsForSetup({
        baseSym,
        fiiInfo,
        candlesMtf,
        chain,
        tech,
        matchedCatalysts,
        isBullish,
        strategyName: `${futInst.symbol} Futures`,
      });

      const futHorizon = resolveHorizonMeta(
        daysToExpiry <= 7 ? 'WEEKLY' : 'SHORT_TERM',
        daysToExpiry <= 7 ? `3–7 Days (${expiry})` : `1–4 Weeks (${expiry})`
      );

      setups.push({
        id: `ai-fut-${futInst.symbol}`,
        symbol: futInst.symbol,
        underlying: baseSym,
        displayContract: `${futInst.symbol} (${expiry})`,
        contractSymbol: null,
        segment: inst.assetClass === 'CURRENCY' ? 'CURRENCY' : 'FUTURES',
        segmentLabel:
          inst.assetClass === 'CURRENCY' ? 'Currency Futures (FUT)' : resolveSegmentLabel('FUTURES'),
        exchange: futInst.exchange,
        tradeStyle: 'FUT',
        ...futHorizon,
        strategyPayoffId: futStratDef.id,
        strategyCategory: futStratDef.category,
        strategyName: futStratDef.name,
        action: isBullish ? 'BUY' : 'SELL',
        optionType: null,
        strike: null,
        expiry,
        daysToExpiry,
        lotSize: futLot,
        spotPrice: inst.price,
        entryPrice: roundPx(futInst.price, futInst.price),
        stopLossPrice: futLevels.stopLossPrice,
        target1Price: futLevels.target1Price,
        target2Price: futLevels.target2Price,
        preferredRatio,
        riskPct: futLevels.riskPct,
        reward1Pct: futLevels.reward1Pct,
        reward2Pct: futLevels.reward2Pct,
        minSlPoints: futLevels.minSlPoints,
        target1Points: futLevels.target1Points,
        target2Points: futLevels.target2Points,
        minRiskINR: Number((futLevels.minSlPoints * futLot).toFixed(0)),
        maxProfit1to2INR: Number((futLevels.target1Points * futLot).toFixed(0)),
        maxProfit1to3INR: Number((futLevels.target2Points * futLot).toFixed(0)),
        confidenceScore: rawConf,
        rsi14: tech.rsi14,
        ema9: tech.ema9,
        ema21: tech.ema21,
        ema50: tech.ema50,
        emaBias: tech.emaBias,
        atr14: tech.atr14,
        atrPct: tech.atrPct,
        pcr: chain.pcr,
        iv: chain.atmIV,
        maxPain: chain.maxPain,
        supportZone: tech.swingSupport,
        resistanceZone: tech.swingResistance,
        buildupLabel: liqPick?.buildupLabel ?? (isBullish ? 'LONG BUILDUP' : 'SHORT BUILDUP'),
        liquidityBias: liqBiasLabel,
        fiiDiiAlignment: fiiInfo.tag,
        fiiDiiNote: fiiInfo.note,
        hedgeLegSummary: null,
        technicalRationale: `Min SL ${futLevels.riskPct}% (${futLevels.minSlPoints} pts) calibrated to 0.68x ATR(14). Targets +${futLevels.reward1Pct}% (1:2) / +${futLevels.reward2Pct}% (1:3).`,
        whySelectedSummary: futReasons.whySelectedSummary,
        reasons: futReasons.reasons,
        candlestickSignals: candlesMtf,
        diagnostic: buildDiagnostic({
          candlesMtf,
          isBullish,
          iv: chain.atmIV,
          daysToExpiry,
          reward1Pct: futLevels.reward1Pct,
          upcomingHolidays,
          matchedCatalysts,
          entryPrice: roundPx(futInst.price, futInst.price),
          lotSize: futLot,
        }),
        aiDeepResearchThesis: null,
        invalidationTrigger: `15m candle close ${isBullish ? 'below' : 'above'} SL ${futLevels.stopLossPrice}.`,
        generatedAt: nowIso,
      });
    }

    // 5. BTST (Buy Today Sell Tomorrow)
    const strongMomentumForBtst =
      Math.abs(dirScore) >= 20 &&
      ((isBullish && tech.rsi14 >= 46 && tech.rsi14 <= 74) ||
        (!isBullish && tech.rsi14 <= 48 && tech.rsi14 >= 26));

    if (strongMomentumForBtst && !isNonTradableSpotIndex(inst)) {
      const btstStratDef = OPTION_PAYOFF_STRATEGY_MAP[isBullish ? 'BUY_CALL' : 'BUY_PUT'];
      const btstLevels = buildDirectionalLevels({
        entryPrice: inst.price,
        direction: isBullish ? 'BUY' : 'SELL',
        atr: tech.atr14 * 1.15,
        swingSupport: tech.swingSupport,
        swingResistance: tech.swingResistance,
        minMovePct: Math.max(minMovePct, 1.0),
        maxSlPctCap: 2.2,
        minSlPctFloor: Math.max(0.45, minMovePct / 2),
      });
      const btstReasons = buildReasonsForSetup({
        baseSym,
        fiiInfo,
        candlesMtf,
        chain,
        tech,
        matchedCatalysts,
        isBullish,
        strategyName: `BTST ${btstStratDef.name}`,
      });

      setups.push({
        id: `ai-btst-${inst.symbol}`,
        symbol: inst.symbol,
        underlying: baseSym,
        displayContract: `${inst.symbol} · BTST Overnight`,
        contractSymbol: null,
        segment: 'BTST',
        segmentLabel: resolveSegmentLabel('BTST'),
        exchange: inst.exchange,
        tradeStyle: 'BTST',
        ...resolveHorizonMeta('WEEKLY', '1–3 Days (BTST)'),
        strategyPayoffId: btstStratDef.id,
        strategyCategory: btstStratDef.category,
        strategyName: btstStratDef.name,
        action: isBullish ? 'BUY' : 'SELL',
        optionType: null,
        strike: null,
        expiry: 'Next Session Open',
        daysToExpiry: 1,
        lotSize,
        spotPrice: inst.price,
        entryPrice: roundPx(inst.price, inst.price),
        stopLossPrice: btstLevels.stopLossPrice,
        target1Price: btstLevels.target1Price,
        target2Price: btstLevels.target2Price,
        preferredRatio,
        riskPct: btstLevels.riskPct,
        reward1Pct: btstLevels.reward1Pct,
        reward2Pct: btstLevels.reward2Pct,
        minSlPoints: btstLevels.minSlPoints,
        target1Points: btstLevels.target1Points,
        target2Points: btstLevels.target2Points,
        minRiskINR: Number((btstLevels.minSlPoints * lotSize).toFixed(0)),
        maxProfit1to2INR: Number((btstLevels.target1Points * lotSize).toFixed(0)),
        maxProfit1to3INR: Number((btstLevels.target2Points * lotSize).toFixed(0)),
        confidenceScore: Math.min(96, rawConf + 3),
        rsi14: tech.rsi14,
        ema9: tech.ema9,
        ema21: tech.ema21,
        ema50: tech.ema50,
        emaBias: tech.emaBias,
        atr14: tech.atr14,
        atrPct: tech.atrPct,
        pcr: chain.pcr,
        iv: chain.atmIV,
        maxPain: chain.maxPain,
        supportZone: tech.swingSupport,
        resistanceZone: tech.swingResistance,
        buildupLabel: liqPick?.buildupLabel ?? 'CLOSING MOMENTUM',
        liquidityBias: liqBiasLabel,
        fiiDiiAlignment: fiiInfo.tag,
        fiiDiiNote: fiiInfo.note,
        hedgeLegSummary: 'Hold overnight into 09:15–10:15 AM IST opening momentum; trail SL to cost after +0.7%.',
        technicalRationale: `Late-session ${isBullish ? 'accumulation' : 'distribution'} (${candlesMtf[2]?.pattern} on 1H, RSI ${tech.rsi14}). Min SL ${btstLevels.riskPct}% targets +${btstLevels.reward1Pct}% / +${btstLevels.reward2Pct}% next-day follow-through.`,
        whySelectedSummary: btstReasons.whySelectedSummary,
        reasons: btstReasons.reasons,
        candlestickSignals: candlesMtf,
        diagnostic: buildDiagnostic({
          candlesMtf,
          isBullish,
          iv: chain.atmIV,
          daysToExpiry: 1,
          reward1Pct: btstLevels.reward1Pct,
          upcomingHolidays,
          matchedCatalysts,
          entryPrice: roundPx(inst.price, inst.price),
          lotSize,
        }),
        aiDeepResearchThesis: null,
        invalidationTrigger: `Gap open beyond SL ${btstLevels.stopLossPrice} or morning VWAP rejection.`,
        generatedAt: nowIso,
      });
    }

    // 6. SHORT TERM SWING AI TRADE (1–4 Weeks Monthly Expiry / 1H + 1D Swing)
    const monthlyExp =
      expList.find((e) => e.kind === 'MONTHLY' && e.days >= 11) ??
      expList.find((e) => e.days >= 11) ??
      expList[expList.length - 1];
    if (
      monthlyExp &&
      (inst.assetClass === 'INDICES' ||
        inst.assetClass === 'COMMODITIES' ||
        inst.symbol === 'USDINR' ||
        ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'BHARTIARTL', 'LT'].includes(
          inst.symbol
        ))
    ) {
      const shortTermStratId: OptionPayoffStrategyId = isBullish
        ? 'BULL_PUT_SPREAD'
        : 'BEAR_CALL_SPREAD';
      const stDef = OPTION_PAYOFF_STRATEGY_MAP[shortTermStratId];
      const stEntrySpot = futInst ? futInst.price : inst.price;
      const stLot = futInst ? Math.max(1, futInst.lotSize || lotSize) : lotSize;
      const stLevels = buildDirectionalLevels({
        entryPrice: stEntrySpot,
        direction: isBullish ? 'BUY' : 'SELL',
        atr: tech.atr14 * 1.9,
        swingSupport: tech.swingSupport * 0.992,
        swingResistance: tech.swingResistance * 1.008,
        minMovePct: Math.max(minMovePct, 1.4),
        maxSlPctCap: inst.assetClass === 'CURRENCY' ? 1.6 : 3.2,
        minSlPctFloor: Math.max(0.7, minMovePct / 2),
      });
      const stReasons = buildReasonsForSetup({
        baseSym,
        fiiInfo,
        candlesMtf,
        chain,
        tech,
        matchedCatalysts,
        isBullish,
        strategyName: `Short-Term ${stDef.name}`,
      });

      setups.push({
        id: `ai-shortterm-${baseSym}-${monthlyExp.value}`,
        symbol: futInst ? futInst.symbol : baseSym,
        underlying: baseSym,
        displayContract: `${baseSym} Short-Term Swing (${monthlyExp.value})`,
        contractSymbol: atmRow ? (isBullish ? atmRow.put.contractSymbol : atmRow.call.contractSymbol) : null,
        segment: inst.assetClass === 'CURRENCY' ? 'CURRENCY' : 'FUTURES',
        segmentLabel: `${inst.assetClass === 'INDICES' ? 'Index' : inst.assetClass === 'COMMODITIES' ? 'Commodity' : 'Stock'} Short-Term Swing`,
        exchange: optExchange,
        tradeStyle: 'HEDGING',
        ...resolveHorizonMeta('SHORT_TERM', `1–4 Weeks (${monthlyExp.days}D)`),
        strategyPayoffId: stDef.id,
        strategyCategory: stDef.category,
        strategyName: stDef.name,
        action: isBullish ? 'BUY' : 'SELL',
        optionType: isBullish ? 'PE' : 'CE',
        strike: atmRow?.strike ?? null,
        expiry: monthlyExp.value,
        daysToExpiry: monthlyExp.days,
        lotSize: stLot,
        spotPrice: inst.price,
        entryPrice: roundPx(stEntrySpot, stEntrySpot),
        stopLossPrice: stLevels.stopLossPrice,
        target1Price: stLevels.target1Price,
        target2Price: stLevels.target2Price,
        preferredRatio,
        riskPct: stLevels.riskPct,
        reward1Pct: stLevels.reward1Pct,
        reward2Pct: stLevels.reward2Pct,
        minSlPoints: stLevels.minSlPoints,
        target1Points: stLevels.target1Points,
        target2Points: stLevels.target2Points,
        minRiskINR: Number((stLevels.minSlPoints * stLot).toFixed(0)),
        maxProfit1to2INR: Number((stLevels.target1Points * stLot).toFixed(0)),
        maxProfit1to3INR: Number((stLevels.target2Points * stLot).toFixed(0)),
        confidenceScore: Math.min(95, rawConf + 2),
        rsi14: tech.rsi14,
        ema9: tech.ema9,
        ema21: tech.ema21,
        ema50: tech.ema50,
        emaBias: tech.emaBias,
        atr14: tech.atr14,
        atrPct: tech.atrPct,
        pcr: chain.pcr,
        iv: chain.atmIV,
        maxPain: chain.maxPain,
        supportZone: tech.swingSupport,
        resistanceZone: tech.swingResistance,
        buildupLabel: `${candlesMtf[2]?.pattern ?? '1H'} + ${candlesMtf[3]?.pattern ?? '1D'} SWING`,
        liquidityBias: liqBiasLabel,
        fiiDiiAlignment: fiiInfo.tag,
        fiiDiiNote: fiiInfo.note,
        hedgeLegSummary: `${stDef.shortDesc} · Monthly ${monthlyExp.value} Swing Hedge (${monthlyExp.days}D)`,
        technicalRationale: `Short-Term (1–4W) trend alignment (${candlesMtf[2]?.pattern} on 1H, ${candlesMtf[3]?.pattern} on 1D) with EMA21/50 structure targeting +${stLevels.reward1Pct}% / +${stLevels.reward2Pct}%.`,
        whySelectedSummary: stReasons.whySelectedSummary,
        reasons: stReasons.reasons,
        candlestickSignals: candlesMtf,
        diagnostic: buildDiagnostic({
          candlesMtf,
          isBullish,
          iv: chain.atmIV,
          daysToExpiry: monthlyExp.days,
          reward1Pct: stLevels.reward1Pct,
          upcomingHolidays,
          matchedCatalysts,
          entryPrice: roundPx(stEntrySpot, stEntrySpot),
          lotSize: stLot,
        }),
        aiDeepResearchThesis: null,
        invalidationTrigger: `Daily close ${isBullish ? 'below' : 'above'} SL ${stLevels.stopLossPrice}.`,
        generatedAt: nowIso,
      });
    }

    // 7. LONG TERM POSITIONAL / QUARTERLY AI TRADE (1–6 Months+ Macro, Results, Dividend/Bonus/Split & 1D Trend)
    const farExp =
      expList.find((e) => e.kind === 'QUARTERLY') ??
      expList[expList.length - 1];
    const dailyBiasSignal = candlesMtf[3] ?? candlesMtf[2];
    const longTermBullish =
      tech.ema21 >= tech.ema50 ||
      dailyBiasSignal?.bias === 'BULLISH' ||
      matchedCatalysts.some(
        (c) =>
          (c.category === 'DIVIDEND_BUYBACK_BONUS_SPLIT' ||
            c.category === 'RESULTS_EARNINGS' ||
            c.category === 'CONTRACT_EVENT') &&
          c.impactBias === 'BULLISH'
      );

    if (
      farExp &&
      (inst.assetClass === 'INDICES' ||
        inst.assetClass === 'COMMODITIES' ||
        inst.symbol === 'USDINR' ||
        [
          'RELIANCE',
          'TCS',
          'HDFCBANK',
          'INFY',
          'ICICIBANK',
          'SBIN',
          'BHARTIARTL',
          'LT',
          'ITC',
          'TATAMOTORS',
        ].includes(inst.symbol))
    ) {
      const ltStratId: OptionPayoffStrategyId = longTermBullish
        ? 'LONG_CALENDAR_CALLS'
        : 'LONG_CALENDAR_PUTS';
      const ltDef = OPTION_PAYOFF_STRATEGY_MAP[ltStratId];
      const ltLevels = buildDirectionalLevels({
        entryPrice: inst.price,
        direction: longTermBullish ? 'BUY' : 'SELL',
        atr: tech.atr14 * 3.1,
        swingSupport: tech.swingSupport * 0.975,
        swingResistance: tech.swingResistance * 1.025,
        minMovePct: Math.max(minMovePct, 3.0),
        maxSlPctCap: inst.assetClass === 'CURRENCY' ? 2.4 : 5.2,
        minSlPctFloor: Math.max(1.5, minMovePct / 2),
      });
      const ltFiiInfo = resolveFiiAlignment(baseSym, longTermBullish, inst.assetClass);
      const ltReasons = buildReasonsForSetup({
        baseSym,
        fiiInfo: ltFiiInfo,
        candlesMtf,
        chain,
        tech,
        matchedCatalysts,
        isBullish: longTermBullish,
        strategyName: `Long-Term ${ltDef.name}`,
      });
      const ltDays = Math.max(35, farExp.days);

      setups.push({
        id: `ai-longterm-${baseSym}-${farExp.value}`,
        symbol: baseSym,
        underlying: baseSym,
        displayContract: `${baseSym} Long-Term (${farExp.value})`,
        contractSymbol: null,
        segment: isNonTradableSpotIndex(inst) ? 'HEDGING' : 'FUTURES',
        segmentLabel: 'Long-Term Positional / Macro',
        exchange: inst.exchange,
        tradeStyle: isNonTradableSpotIndex(inst) ? 'HEDGING' : 'FUT',
        ...resolveHorizonMeta('LONG_TERM', `1–6 Months (${ltDays}D+)`),
        strategyPayoffId: ltDef.id,
        strategyCategory: ltDef.category,
        strategyName: ltDef.name,
        action: longTermBullish ? 'BUY' : 'SELL',
        optionType: null,
        strike: atmRow?.strike ?? null,
        expiry: farExp.value,
        daysToExpiry: ltDays,
        lotSize,
        spotPrice: inst.price,
        entryPrice: roundPx(inst.price, inst.price),
        stopLossPrice: ltLevels.stopLossPrice,
        target1Price: ltLevels.target1Price,
        target2Price: ltLevels.target2Price,
        preferredRatio,
        riskPct: ltLevels.riskPct,
        reward1Pct: ltLevels.reward1Pct,
        reward2Pct: ltLevels.reward2Pct,
        minSlPoints: ltLevels.minSlPoints,
        target1Points: ltLevels.target1Points,
        target2Points: ltLevels.target2Points,
        minRiskINR: Number((ltLevels.minSlPoints * lotSize).toFixed(0)),
        maxProfit1to2INR: Number((ltLevels.target1Points * lotSize).toFixed(0)),
        maxProfit1to3INR: Number((ltLevels.target2Points * lotSize).toFixed(0)),
        confidenceScore: Math.min(95, rawConf + (dailyBiasSignal?.strength ?? 1) * 2),
        rsi14: tech.rsi14,
        ema9: tech.ema9,
        ema21: tech.ema21,
        ema50: tech.ema50,
        emaBias: tech.emaBias,
        atr14: tech.atr14,
        atrPct: tech.atrPct,
        pcr: chain.pcr,
        iv: chain.atmIV,
        maxPain: chain.maxPain,
        supportZone: tech.swingSupport,
        resistanceZone: tech.swingResistance,
        buildupLabel: `1D ${dailyBiasSignal?.pattern ?? 'TREND'} · POSITIONAL`,
        liquidityBias: liqBiasLabel,
        fiiDiiAlignment: ltFiiInfo.tag,
        fiiDiiNote: ltFiiInfo.note,
        hedgeLegSummary: `${ltDef.shortDesc} · Far Expiry ${farExp.value} / Cash Delivery Accumulation`,
        technicalRationale: `Long-Term (1–6M) 1D candlestick (${dailyBiasSignal?.pattern}), EMA21 ₹${tech.ema21} vs EMA50 ₹${tech.ema50}, institutional macro/results/dividend flow targeting +${ltLevels.reward1Pct}% / +${ltLevels.reward2Pct}%.`,
        whySelectedSummary: ltReasons.whySelectedSummary,
        reasons: ltReasons.reasons,
        candlestickSignals: candlesMtf,
        diagnostic: buildDiagnostic({
          candlesMtf,
          isBullish: longTermBullish,
          iv: chain.atmIV,
          daysToExpiry: ltDays,
          reward1Pct: ltLevels.reward1Pct,
          upcomingHolidays,
          matchedCatalysts,
          entryPrice: roundPx(inst.price, inst.price),
          lotSize,
        }),
        aiDeepResearchThesis: null,
        invalidationTrigger: `Weekly closing break ${longTermBullish ? 'below' : 'above'} SL ${ltLevels.stopLossPrice}.`,
        generatedAt: nowIso,
      });
    }
  }

  const qualifying = setups
    .filter((s) => s.reward1Pct >= minMovePct)
    .sort((a, b) => b.confidenceScore - a.confidenceScore);

  const dossier: AiTradeFiiDiiDossier = {
    fetchedAt: nowIso,
    latestDate: fiiDiiSnap.latestDate,
    flowRegime: fiiDiiSnap.summary.flowRegime,
    fiiNetCashCr,
    diiNetCashCr,
    combinedNetCashCr,
    fiiIndexFuturesCr: latestFiiRec?.fiiIndexFuturesCr ?? fiiDiiSnap.summary.fiiIndexFuturesTotalCr,
    fiiIndexOptionsCr: latestFiiRec?.fiiIndexOptionsCr ?? fiiDiiSnap.summary.fiiIndexOptionsTotalCr,
    fiiStockFuturesCr: latestFiiRec?.fiiStockFuturesCr ?? fiiDiiSnap.summary.fiiStockFuturesTotalCr,
    fiiStockOptionsCr: latestFiiRec?.fiiStockOptionsCr ?? fiiDiiSnap.summary.fiiStockOptionsTotalCr,
    fiiIndexLongContracts: fiiIdxLong,
    fiiIndexShortContracts: fiiIdxShort,
    fiiIndexNetContracts: fiiIdxNet,
    fiiLongShortRatioPct,
    fiiStockNetContracts: fiiStockNet,
    fiiCallLongMinusShort,
    fiiPutLongMinusShort,
    diiNetDerivativesContracts: diiOiRow?.totalNetContracts ?? 0,
    proNetDerivativesContracts: proOiRow?.totalNetContracts ?? 0,
    clientNetDerivativesContracts: clientOiRow?.totalNetContracts ?? 0,
    technicalBias: fiiTechnicalBias,
    niftyAnchorPrice: niftyEval.inst.price,
    niftyRsi14: niftyEval.tech.rsi14,
    niftyEmaTrend: niftyEval.tech.emaBias,
    niftyPcrOI: niftyEval.chain.pcr,
    indiaVix,
    upcomingExpiries,
    upcomingHolidays,
    topDemandZones,
    topSupplyZones,
    technicalSignals,
    aiDeepResearchSummary: null,
    aiMacroCatalystNote: null,
    aiStrategyGuidance: null,
  };

  let aiResearchStatus: AiTradeScanSnapshot['aiResearchStatus'] = 'KEY_REQUIRED';
  let aiResearchModel: string | null = null;
  let aiResearchError: string | null = null;

  if (!process.env.GEMINI_API_KEY) {
    aiResearchStatus = 'KEY_REQUIRED';
    aiResearchError =
      'GEMINI_API_KEY is not configured in Secrets. Quantitative FII/DII, 36-Strategy Payoffs, Multi-Timeframe Candlesticks & Live News/Corporate Catalysts remain active.';
  } else {
    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const seenId = new Set<string>();
      const topForAi: AiTradeSetup[] = [];
      const horizonsOrder: AiTradeHorizon[] = ['WEEKLY', 'SHORT_TERM', 'LONG_TERM'];
      for (const h of horizonsOrder) {
        for (const p of qualifying.filter((s) => s.horizon === h).slice(0, 3)) {
          if (!seenId.has(p.id)) {
            seenId.add(p.id);
            topForAi.push(p);
          }
        }
      }
      const catsOrder: Array<'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'OTHERS'> = [
        'BULLISH',
        'BEARISH',
        'NEUTRAL',
        'OTHERS',
      ];
      for (const cat of catsOrder) {
        for (const p of qualifying.filter((s) => s.strategyCategory === cat).slice(0, 2)) {
          if (!seenId.has(p.id)) {
            seenId.add(p.id);
            topForAi.push(p);
          }
        }
      }
      for (const p of qualifying) {
        if (topForAi.length >= 20) break;
        if (!seenId.has(p.id)) {
          seenId.add(p.id);
          topForAi.push(p);
        }
      }

      const compactPromptData = {
        fiiDii: {
          latestDate: dossier.latestDate,
          flowRegime: dossier.flowRegime,
          fiiNetCashCr: dossier.fiiNetCashCr,
          diiNetCashCr: dossier.diiNetCashCr,
          fiiLongShortRatioPct: dossier.fiiLongShortRatioPct,
          fiiIndexNetContracts: dossier.fiiIndexNetContracts,
          technicalBias: dossier.technicalBias,
          indiaVix: dossier.indiaVix,
          niftyPcrOI: dossier.niftyPcrOI,
          upcomingExpiries: dossier.upcomingExpiries,
          upcomingHolidays: dossier.upcomingHolidays,
        },
        liveMacroCorporateNews: liveCatalysts.items.slice(0, 14).map((c) => ({
          category: c.categoryLabel,
          bias: c.impactBias,
          symbols: c.relatedSymbols,
          headline: c.headline,
        })),
        candidates: topForAi.map((c) => ({
          id: c.id,
          contract: c.displayContract,
          horizon: `${c.horizonLabel} (${c.holdingWindow})`,
          strategy36: `${c.strategyCategory}: ${c.strategyName}`,
          style: c.tradeStyle,
          action: c.action,
          entry: c.entryPrice,
          sl: c.stopLossPrice,
          t1_1to2: c.target1Price,
          t2_1to3: c.target2Price,
          candlesticks: c.candlestickSignals.map((m) => `${m.timeframe}:${m.pattern}`).join(', '),
          reasons: c.reasons.map((r) => `${r.label}: ${r.detail}`).slice(0, 3),
        })),
      };

      const promptText = `Analyze this live FII/DII dossier, Weekly / Short-Term (1-4W) / Long-Term (1-6M+) setups, live Political/Budget, World/War Geopolitical, Quarterly/Annual Results, Dividend/Buyback/Bonus/Split, Contract/Event headlines, Multi-Timeframe Candlesticks (5m/15m/1H/1D), and the 36 Option Strategy candidates (${OPTION_PAYOFF_STRATEGIES.length} Bullish/Bearish/Neutral/Others templates) enforcing >=${minMovePct}% return and 1:2 / 1:3 R:R:\n\n${JSON.stringify(
        compactPromptData
      )}`;

      const genConfig = {
        systemInstruction:
          'You are a Senior Indian Institutional Derivatives & Macro Strategist. Explain explicitly WHY each trade is selected by citing exact FII/DII flows, multi-timeframe candlestick patterns, 36-strategy payoff edge (Bullish/Bearish/Neutral/Others), and real macro/political/budget/war/corporate-action/results catalysts present in the data. Return strictly valid JSON.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            fiiDiiDeepSummary: {
              type: Type.STRING,
              description:
                '2-3 sentences analyzing FII vs DII flows, index/stock futures ratio, option skew, and multi-timeframe candlestick alignment.',
            },
            upcomingMacroCatalystNote: {
              type: Type.STRING,
              description:
                '1-2 sentences synthesizing live political/budget, world/war geopolitical, corporate results/dividend/buyback/bonus/contract news, and upcoming expiry risks.',
            },
            tacticalStrategyGuidance: {
              type: Type.STRING,
              description:
                '1-2 sentences recommending when to deploy Bullish, Bearish, Neutral (Iron Condor/Butterfly/Jade Lizard), and Others (Straddle/Strip/Strap) across 1:2 / 1:3 R:R.',
            },
            setupTheses: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  whyGiven: {
                    type: Type.STRING,
                    description:
                      'Explicit 2-sentence explanation of WHY AI selected this trade (referencing candlestick timeframe pattern, FII/DII data, news/corporate catalyst, and 36-strategy Entry/SL/Target payoff).',
                  },
                  invalidation: {
                    type: Type.STRING,
                    description: 'Exact price, candlestick, or macro invalidation trigger.',
                  },
                  scoreAdjustment: {
                    type: Type.INTEGER,
                    description: 'Adjustment between -5 and +5.',
                  },
                },
              },
            },
          },
        },
      };

      let usedModel = 'gemini-4-hydrogen';
      let response;
      try {
        response = await ai.models.generateContent({
          model: usedModel,
          contents: promptText,
          config: genConfig,
        });
      } catch (primaryErr: unknown) {
        const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429')) {
          usedModel = 'gemini-2.5-flash';
          response = await ai.models.generateContent({
            model: usedModel,
            contents: promptText,
            config: genConfig,
          });
        } else {
          throw primaryErr;
        }
      }

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        fiiDiiDeepSummary?: string;
        upcomingMacroCatalystNote?: string;
        tacticalStrategyGuidance?: string;
        setupTheses?: Array<{
          id?: string;
          whyGiven?: string;
          invalidation?: string;
          scoreAdjustment?: number;
        }>;
      };

      dossier.aiDeepResearchSummary = parsed.fiiDiiDeepSummary || null;
      dossier.aiMacroCatalystNote = parsed.upcomingMacroCatalystNote || null;
      dossier.aiStrategyGuidance = parsed.tacticalStrategyGuidance || null;

      if (Array.isArray(parsed.setupTheses)) {
        const thesisMap = new Map(
          parsed.setupTheses.filter((x) => x?.id).map((x) => [x.id!, x])
        );
        for (const s of qualifying) {
          const match = thesisMap.get(s.id);
          if (match) {
            if (match.whyGiven) s.aiDeepResearchThesis = match.whyGiven;
            if (match.invalidation) s.invalidationTrigger = match.invalidation;
            if (typeof match.scoreAdjustment === 'number') {
              s.confidenceScore = Math.max(
                55,
                Math.min(98, s.confidenceScore + Math.max(-5, Math.min(5, match.scoreAdjustment)))
              );
            }
          }
        }
        qualifying.sort((a, b) => b.confidenceScore - a.confidenceScore);
      }

      aiResearchStatus = 'LIVE_GEMINI';
      aiResearchModel = usedModel;
    } catch (err: unknown) {
      aiResearchStatus = 'ERROR';
      aiResearchModel = 'gemini-4-hydrogen';
      aiResearchError =
        err instanceof Error
          ? err.message
          : 'Gemini AI deep research request failed; displaying quantitative FII/DII, 36-strategy & catalyst calculations.';
    }
  }

  const snapshot: AiTradeScanSnapshot = {
    generatedAt: nowIso,
    minMovePct,
    preferredRatio,
    marketStatus: anyMarketOpen ? 'OPEN' : 'CLOSED',
    totalScannedSymbols: evaluated.length,
    qualifyingSetupsCount: qualifying.length,
    aiResearchStatus,
    aiResearchModel,
    aiResearchError,
    fiiDiiDossier: dossier,
    catalystFeed: liveCatalysts.items.slice(0, 20),
    setups: qualifying,
    sources: Array.from(
      new Set([
        '5m/15m/1H/1D Multi-Timeframe Candlesticks & EMA/RSI/ATR',
        '36 Option Payoff Strategy Templates (Bullish/Bearish/Neutral/Others)',
        ...liveCatalysts.sources,
        ...fiiDiiSnap.sources,
        ...deepSnap.sources,
        ...liqSnap.sources,
        ...(aiResearchStatus === 'LIVE_GEMINI' ? ['Gemini AI Deep Research (gemini-4-hydrogen)'] : []),
      ])
    ),
  };

  scanCache.set(cacheKey, { data: snapshot, expiresAt: Date.now() + CACHE_TTL_MS });
  return snapshot;
}
