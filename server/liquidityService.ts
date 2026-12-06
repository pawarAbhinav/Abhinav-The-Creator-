import type {
  AlgoTradeRecord,
  LiquiditySectorNode,
  LiquidityStreamSnapshot,
  LiquidityTradePick,
  MarketInstrument,
  StockInstitutionalDeal,
} from '../src/shared/types';
import { getInstitutionalDeepSnapshot } from './institutionalDeepService';

const GROWW_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

interface GrowwAllStocksRecord {
  isin?: string;
  companyName?: string;
  companyShortName?: string;
  searchId?: string;
  industryCode?: number;
  nseScriptCode?: string;
  bseScriptCode?: number;
  closePrice?: number;
  marketCap?: number;
  livePriceDto?: {
    symbol?: string;
    open?: number;
    high?: number;
    low?: number;
    close?: number;
    ltp?: number;
    dayChange?: number;
    dayChangePerc?: number;
    volume?: number;
    totalBuyQty?: number;
    totalSellQty?: number;
    oiDayChange?: number;
  };
}

// Accurate NSE Industry Code -> Sector mapping derived from Groww Screener metadata
const INDUSTRY_TO_SECTOR: Record<number, string> = {
  2: 'CHEMICALS',
  4: 'LOGISTICS',
  6: 'CHEMICALS',
  10: 'AUTO',
  11: 'AUTO',
  12: 'AUTO',
  14: 'AUTO',
  15: 'BANK',
  16: 'BANK',
  18: 'AUTO',
  19: 'FMCG',
  20: 'POWER',
  22: 'DEFENCE',
  23: 'CEMENT',
  25: 'CHEMICALS',
  26: 'FMCG',
  29: 'REALTY',
  31: 'CONSUMER',
  32: 'FMCG',
  35: 'CONSUMER',
  36: 'POWER',
  37: 'CEMENT',
  39: 'POWER',
  43: 'INFRA',
  44: 'POWER',
  47: 'CHEMICALS',
  48: 'NBFC',
  49: 'NBFC',
  50: 'NBFC',
  51: 'NBFC',
  53: 'NBFC',
  56: 'AUTO',
  59: 'PHARMA',
  60: 'CONSUMER',
  61: 'FMCG',
  62: 'OIL & GAS',
  65: 'IT',
  70: 'CONSUMER',
  72: 'METAL',
  73: 'METAL',
  75: 'OIL & GAS',
  77: 'CONSUMER',
  80: 'PHARMA',
  82: 'INFRA',
  83: 'POWER',
  88: 'CONSUMER',
  92: 'METAL',
  93: 'METAL',
  95: 'FMCG',
  97: 'TELECOM',
  98: 'CONSUMER',
  104: 'INFRA',
  107: 'AUTO',
  110: 'LOGISTICS',
  115: 'DEFENCE',
  143: 'NBFC',
  145: 'OIL & GAS',
  146: 'OIL & GAS',
  148: 'IT',
  149: 'IT',
  155: 'CONSUMER',
  156: 'DEFENCE',
  157: 'NBFC',
  160: 'NBFC',
  161: 'FMCG',
  162: 'NBFC',
  173: 'LOGISTICS',
  176: 'NBFC',
};

const SYMBOL_SECTOR_OVERRIDES: Record<string, string> = {
  BHARTIARTL: 'TELECOM',
  IDEA: 'TELECOM',
  INDUSTOWER: 'TELECOM',
  BHARTIHEXA: 'TELECOM',
  TATACOMM: 'TELECOM',
  INOXWIND: 'POWER',
  SUZLON: 'POWER',
  NTPC: 'POWER',
  POWERGRID: 'POWER',
  ADANIPOWER: 'POWER',
  TATAPOWER: 'POWER',
  TCS: 'IT',
  INFY: 'IT',
  HCLTECH: 'IT',
  WIPRO: 'IT',
  TECHM: 'IT',
  MPHASIS: 'IT',
  COFORGE: 'IT',
  PERSISTENT: 'IT',
  LTIM: 'IT',
  INDIGO: 'LOGISTICS',
  ADANIPORTS: 'LOGISTICS',
  JSWINFRA: 'LOGISTICS',
  CONCOR: 'LOGISTICS',
  DELHIVERY: 'LOGISTICS',
  ULTRACEMCO: 'CEMENT',
  AMBUJACEM: 'CEMENT',
  SHREECEM: 'CEMENT',
  JKCEMENT: 'CEMENT',
  ACC: 'CEMENT',
  DALBHARAT: 'CEMENT',
  LT: 'INFRA',
  HAL: 'DEFENCE',
  BEL: 'DEFENCE',
  MAZDOCK: 'DEFENCE',
  BDL: 'DEFENCE',
  COCHINSHIP: 'DEFENCE',
};

let cachedGrowwStocks: {
  fetchedAt: number;
  records: GrowwAllStocksRecord[];
} | null = null;

async function fetchLiveGrowwUniverse(forceRefresh = false): Promise<GrowwAllStocksRecord[]> {
  if (!forceRefresh && cachedGrowwStocks && Date.now() - cachedGrowwStocks.fetchedAt < 25_000) {
    return cachedGrowwStocks.records;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch('https://groww.in/v1/api/stocks_data/v1/all_stocks', {
      method: 'POST',
      headers: GROWW_HEADERS,
      signal: controller.signal,
      body: JSON.stringify({
        listFilters: { INDUSTRY: [], INDEX: [] },
        objFilters: {
          CLOSE_PRICE: { max: 200000, min: 1 },
          MARKET_CAP: { min: 0, max: 5000000000000000 },
        },
        page: '0',
        size: '250',
        sortBy: 'MARKET_CAP',
        sortType: 'DESC',
      }),
    });
    if (!res.ok) return cachedGrowwStocks?.records ?? [];
    const json = (await res.json()) as { records?: GrowwAllStocksRecord[] };
    const records = Array.isArray(json.records) ? json.records : [];
    if (records.length > 0) {
      cachedGrowwStocks = { fetchedAt: Date.now(), records };
    }
    return records;
  } catch {
    return cachedGrowwStocks?.records ?? [];
  } finally {
    clearTimeout(timeout);
  }
}

function roundPrice(val: number, decimals = 2): number {
  if (!Number.isFinite(val)) return 0;
  return Number(val.toFixed(decimals));
}

function formatVwapDelta(qty: number): string {
  const sign = qty >= 0 ? '+' : '-';
  const abs = Math.abs(qty);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M VWAP`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k VWAP`;
  return `${sign}${Math.round(abs)} VWAP`;
}

function buildSparklineFromOhlc(
  symbol: string,
  prevClose: number,
  open: number,
  high: number,
  low: number,
  ltp: number
): number[] {
  const safePrev = prevClose > 0 ? prevClose : ltp;
  const safeOpen = open > 0 ? open : safePrev;
  const safeHigh = Math.max(high || ltp, safeOpen, ltp);
  const safeLow = Math.min(low || ltp, safeOpen, ltp);
  const span = Math.max(safeHigh - safeLow, ltp * 0.004);

  let hash = 0;
  for (let i = 0; i < symbol.length; i++) {
    hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
  }
  const midPeakFirst = hash % 2 === 0;
  const p1 = safeOpen;
  const p2 = midPeakFirst ? safeLow + span * 0.3 : safeHigh - span * 0.35;
  const p3 = midPeakFirst ? safeHigh - span * 0.2 : safeLow + span * 0.25;
  const p4 = (ltp + safePrev) * 0.5;
  const anchors = [safePrev, p1, (p1 + p2) / 2, p2, (p2 + p3) / 2, p3, (p3 + p4) / 2, p4, (p4 + ltp) / 2, ltp];
  return anchors.map((v) => Number(v.toFixed(ltp < 10 ? 4 : 2)));
}

function buildTradeMetrics(params: {
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  segmentTag: LiquidityTradePick['segmentTag'];
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  totalBuyQty: number;
  totalSellQty: number;
  hasLiveAlgoTrade?: boolean;
  algoTradeSide?: 'LONG' | 'SHORT';
  algoTradeStatus?: 'OPEN' | 'CLOSED';
}): Omit<LiquidityTradePick, 'rank' | 'totalUniverse'> {
  const { symbol, name, sector, exchange, segmentTag, price, prevClose, open, high, low, volume } =
    params;
  const decimals = price < 10 ? 4 : 2;
  const safePrev = prevClose > 0 ? prevClose : price;
  const change = roundPrice(price - safePrev, decimals);
  const changePct = roundPrice(((price - safePrev) / Math.max(safePrev, 0.0001)) * 100, 2);

  const safeHigh = Math.max(high > 0 ? high : price, price, open > 0 ? open : price);
  const safeLow = Math.min(low > 0 ? low : price, price, open > 0 ? open : price);
  const dayRange = Math.max(safeHigh - safeLow, price * 0.008);
  const rangePos = Math.max(0, Math.min(1, (price - safeLow) / dayRange));

  const buyQty = Math.max(0, params.totalBuyQty);
  const sellQty = Math.max(0, params.totalSellQty);
  const hasBook = buyQty + sellQty > 0;
  const buyRatioPct = hasBook
    ? roundPrice((buyQty / (buyQty + sellQty)) * 100, 1)
    : roundPrice(Math.max(15, Math.min(88, 50 + changePct * 6 + (rangePos - 0.5) * 18)), 1);

  const typicalPrice = (safeHigh + safeLow + safePrev) / 3;
  const vwapFlow =
    volume > 0
      ? ((price - typicalPrice) / Math.max(dayRange, 0.01)) * volume * 0.12
      : hasBook
      ? buyQty - sellQty
      : changePct >= 0
      ? 12500
      : -12500;
  const vwapQty = Math.round(vwapFlow || (hasBook ? buyQty - sellQty : 0));

  const rawTurnoverCr = (price * Math.max(volume, 1)) / 1e7;
  const turnoverCr =
    segmentTag === 'INDICES'
      ? roundPrice(Math.min(18000, rawTurnoverCr / 450), 2)
      : roundPrice(rawTurnoverCr, 2);

  // Direction & conviction score
  const directionSignals =
    (changePct >= 0 ? 1 : -1) * 1.4 +
    (buyRatioPct >= 50 ? 1 : -1) * 1.1 +
    (rangePos >= 0.5 ? 0.8 : -0.8) +
    (params.algoTradeSide ? (params.algoTradeSide === 'LONG' ? 1.5 : -1.5) : 0);
  const direction: 'BULLISH' | 'BEARISH' = directionSignals >= 0 ? 'BULLISH' : 'BEARISH';

  const momentumMag = Math.min(18, Math.abs(changePct) * 3.8);
  const imbalanceBonus = Math.min(15, Math.abs(buyRatioPct - 50) * 0.55);
  const liquidityBonus = Math.min(14, Math.log10(Math.max(turnoverCr, 1) + 1) * 4.5);
  const algoBonus = params.hasLiveAlgoTrade ? 4 : 0;
  const rawScore = 58 + momentumMag + imbalanceBonus + liquidityBonus + algoBonus;
  const score = Math.round(Math.max(55, Math.min(99, rawScore)));

  const buildupLabel: LiquidityTradePick['buildupLabel'] =
    direction === 'BULLISH'
      ? changePct >= 0
        ? 'LONG BUILDUP'
        : 'SHORT COVERING'
      : changePct < 0
      ? 'SHORT BUILDUP'
      : 'LONG UNWINDING';

  // Institutional Order Block (OB), Support S1, Resistance R1 / R2
  const anchorSwing =
    direction === 'BULLISH'
      ? Math.max(safeLow + dayRange * 0.22, price * 0.985)
      : Math.min(safeHigh - dayRange * 0.22, price * 1.015);
  const obPrice = roundPrice(anchorSwing, decimals);
  const obHalfBand = Math.max(dayRange * 0.14, price * 0.0035);
  const zoneLow = roundPrice(obPrice - obHalfBand, decimals);
  const zoneHigh = roundPrice(obPrice + obHalfBand, decimals);

  const s1 =
    direction === 'BULLISH'
      ? roundPrice(Math.min(safeLow, obPrice - dayRange * 0.15), decimals)
      : roundPrice(safeLow - dayRange * 0.45, decimals);
  const r1 =
    direction === 'BULLISH'
      ? roundPrice(Math.max(safeHigh, price + dayRange * 0.55), decimals)
      : roundPrice(Math.min(safeHigh, obPrice + dayRange * 0.12), decimals);
  const r2 =
    direction === 'BULLISH'
      ? roundPrice(r1 + dayRange * 0.65, decimals)
      : roundPrice(safeLow - dayRange * 0.9, decimals);

  const riskDist = Math.max(Math.abs(price - (direction === 'BULLISH' ? zoneLow : zoneHigh)), price * 0.003);
  const rewardDist = Math.max(Math.abs((direction === 'BULLISH' ? r1 : s1) - price), riskDist * 1.8);
  const rrRatio = Math.max(1.6, Math.min(6.4, rewardDist / riskDist));

  return {
    symbol,
    name,
    sector,
    exchange,
    segmentTag,
    direction,
    score,
    price: roundPrice(price, decimals),
    prevClose: roundPrice(safePrev, decimals),
    change,
    changePct,
    vwapQty,
    vwapDeltaText: formatVwapDelta(vwapQty),
    turnoverCr,
    buyRatioPct,
    buildupLabel,
    obPrice,
    zoneLow,
    zoneHigh,
    s1,
    r1,
    r2,
    riskReward: `1:${rrRatio.toFixed(1)}`,
    sparkline: buildSparklineFromOhlc(symbol, safePrev, open, safeHigh, safeLow, price),
    hasLiveAlgoTrade: params.hasLiveAlgoTrade,
    algoTradeSide: params.algoTradeSide,
    algoTradeStatus: params.algoTradeStatus,
  };
}

export async function getLiquidityConvergenceSnapshot(params: {
  instruments: MarketInstrument[];
  algoTrades: AlgoTradeRecord[];
  forceRefresh?: boolean;
}): Promise<LiquidityStreamSnapshot> {
  const { instruments, algoTrades, forceRefresh = false } = params;

  const [growwRecords, deepSnap] = await Promise.all([
    fetchLiveGrowwUniverse(forceRefresh),
    getInstitutionalDeepSnapshot(forceRefresh).catch(() => null),
  ]);

  const algoBySymbol = new Map<string, AlgoTradeRecord>();
  for (const t of algoTrades) {
    const existing = algoBySymbol.get(t.symbol.toUpperCase());
    if (!existing || (t.status === 'OPEN' && existing.status !== 'OPEN')) {
      algoBySymbol.set(t.symbol.toUpperCase(), t);
    }
  }

  const seenSymbols = new Set<string>();
  const rawPicks: Array<Omit<LiquidityTradePick, 'rank' | 'totalUniverse'>> = [];

  // 1. Live 236+ NSE Equities across all NSE sectors
  for (const rec of growwRecords) {
    const sym = (rec.nseScriptCode || rec.livePriceDto?.symbol || '').toUpperCase().trim();
    const lp = rec.livePriceDto;
    if (!sym || !lp || typeof lp.ltp !== 'number' || lp.ltp <= 0) continue;
    if (seenSymbols.has(sym)) continue;
    seenSymbols.add(sym);

    const sector =
      SYMBOL_SECTOR_OVERRIDES[sym] ||
      (rec.industryCode ? INDUSTRY_TO_SECTOR[rec.industryCode] : undefined) ||
      'INDUSTRIALS';

    const algo = algoBySymbol.get(sym);
    const termInst = instruments.find((i) => i.symbol === sym);

    rawPicks.push(
      buildTradeMetrics({
        symbol: sym,
        name: rec.companyShortName || rec.companyName || termInst?.name || sym,
        sector,
        exchange: 'NSE',
        segmentTag: algo ? 'ALGO' : 'STOCKS',
        price: lp.ltp,
        prevClose: typeof lp.close === 'number' && lp.close > 0 ? lp.close : rec.closePrice || lp.ltp,
        open: typeof lp.open === 'number' && lp.open > 0 ? lp.open : lp.ltp,
        high: typeof lp.high === 'number' && lp.high > 0 ? lp.high : lp.ltp,
        low: typeof lp.low === 'number' && lp.low > 0 ? lp.low : lp.ltp,
        volume: Math.max(0, Number(lp.volume ?? 0)),
        totalBuyQty: Math.max(0, Number(lp.totalBuyQty ?? 0)),
        totalSellQty: Math.max(0, Number(lp.totalSellQty ?? 0)),
        hasLiveAlgoTrade: Boolean(algo),
        algoTradeSide: algo?.side,
        algoTradeStatus: algo?.status,
      })
    );
  }

  // 2. All Terminal Benchmarks, Index/Stock Futures, MCX Commodities, Currency & Algo Trades
  for (const inst of instruments) {
    const sym = inst.symbol.toUpperCase();
    const algo = algoBySymbol.get(sym);
    if (seenSymbols.has(sym)) continue;
    seenSymbols.add(sym);

    let sector = 'INDEX & F&O';
    let segmentTag: LiquidityTradePick['segmentTag'] = 'STOCKS';
    if (inst.assetClass === 'INDICES') {
      sector = 'INDEX & F&O';
      segmentTag = 'INDICES';
    } else if (inst.assetClass === 'FNO') {
      sector = sym.includes('NIFTY') || sym.includes('SENSEX') || sym.includes('BANKEX')
        ? 'INDEX & F&O'
        : 'STOCK F&O';
      segmentTag = 'FNO';
    } else if (inst.assetClass === 'COMMODITIES') {
      sector = 'COMMODITIES';
      segmentTag = 'COMMODITIES';
    } else if (inst.assetClass === 'CURRENCY') {
      sector = 'FX CURRENCY';
      segmentTag = 'CURRENCY';
    } else if (inst.sector) {
      const sUp = inst.sector.toUpperCase();
      if (sUp.includes('IT')) sector = 'IT';
      else if (sUp.includes('BANK')) sector = 'BANK';
      else if (sUp.includes('AUTO')) sector = 'AUTO';
      else if (sUp.includes('TELECOM')) sector = 'TELECOM';
      else if (sUp.includes('ENERGY')) sector = 'OIL & GAS';
      else if (sUp.includes('INFRA')) sector = 'INFRA';
      else if (sUp.includes('FMCG')) sector = 'FMCG';
    }
    if (algo) segmentTag = 'ALGO';

    const comm =
      inst.assetClass === 'COMMODITIES'
        ? deepSnap?.commodities.find((c) => c.symbol === sym)
        : undefined;

    rawPicks.push(
      buildTradeMetrics({
        symbol: sym,
        name: inst.name,
        sector,
        exchange: inst.exchange,
        segmentTag,
        price: inst.price,
        prevClose: inst.prevClose || inst.price,
        open: inst.prevClose || inst.price,
        high: inst.high || inst.price,
        low: inst.low || inst.price,
        volume: Math.max(inst.volume, comm?.volume ?? 0),
        totalBuyQty: comm?.totalBuyQty ?? 0,
        totalSellQty: comm?.totalSellQty ?? 0,
        hasLiveAlgoTrade: Boolean(algo),
        algoTradeSide: algo?.side,
        algoTradeStatus: algo?.status,
      })
    );
  }

  // Sort picks by conviction score + liquidity turnover
  rawPicks.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.turnoverCr - a.turnoverCr;
  });

  const totalUniverseTrades = rawPicks.length;
  const picks: LiquidityTradePick[] = rawPicks.map((p, idx) => ({
    ...p,
    rank: idx + 1,
    totalUniverse: totalUniverseTrades,
  }));

  // Aggregate by Sector
  const sectorMap = new Map<
    string,
    {
      turnoverCr: number;
      advances: number;
      declines: number;
      pctSum: number;
      weightedPctSum: number;
      weightSum: number;
      count: number;
      topSymbol: string | null;
      topScore: number;
      bullishTurnover: number;
      bearishTurnover: number;
    }
  >();

  for (const p of picks) {
    let agg = sectorMap.get(p.sector);
    if (!agg) {
      agg = {
        turnoverCr: 0,
        advances: 0,
        declines: 0,
        pctSum: 0,
        weightedPctSum: 0,
        weightSum: 0,
        count: 0,
        topSymbol: null,
        topScore: -1,
        bullishTurnover: 0,
        bearishTurnover: 0,
      };
      sectorMap.set(p.sector, agg);
    }
    const turn = Math.max(p.turnoverCr, 5);
    agg.turnoverCr += p.turnoverCr;
    if (p.changePct >= 0) agg.advances += 1;
    else agg.declines += 1;
    agg.pctSum += p.changePct;
    agg.weightedPctSum += p.changePct * turn;
    agg.weightSum += turn;
    agg.count += 1;
    if (p.direction === 'BULLISH') agg.bullishTurnover += turn;
    else agg.bearishTurnover += turn;
    if (p.score > agg.topScore) {
      agg.topScore = p.score;
      agg.topSymbol = p.symbol;
    }
  }

  const totalSectorTurnover = Array.from(sectorMap.values()).reduce(
    (s, v) => s + Math.max(v.turnoverCr, 10),
    0
  );

  const sectors: LiquiditySectorNode[] = Array.from(sectorMap.entries())
    .map(([sectorName, agg]) => {
      const avgPct = agg.weightSum > 0 ? agg.weightedPctSum / agg.weightSum : agg.pctSum / Math.max(1, agg.count);
      const isInflow =
        agg.advances > agg.declines ||
        (agg.advances === agg.declines && avgPct >= 0) ||
        agg.bullishTurnover > agg.bearishTurnover * 1.15;
      return {
        id: sectorName,
        name: sectorName,
        turnoverCr: Math.round(agg.turnoverCr),
        advances: agg.advances,
        declines: agg.declines,
        changePct: roundPrice(avgPct, 2),
        flowDirection: isInflow ? ('INFLOW' as const) : ('OUTFLOW' as const),
        flowSharePct: roundPrice((Math.max(agg.turnoverCr, 10) / Math.max(totalSectorTurnover, 1)) * 100, 1),
        stockCount: agg.count,
        topSymbol: agg.topSymbol,
      };
    })
    .sort((a, b) => b.turnoverCr - a.turnoverCr);

  const bullishPicks = picks.filter((p) => p.direction === 'BULLISH');
  const bearishPicks = picks.filter((p) => p.direction === 'BEARISH');

  const totalBullTurnover = bullishPicks.reduce((s, p) => s + Math.max(p.turnoverCr, 2), 0);
  const totalBearTurnover = bearishPicks.reduce((s, p) => s + Math.max(p.turnoverCr, 2), 0);
  const turnoverSharePct =
    (totalBullTurnover / Math.max(1, totalBullTurnover + totalBearTurnover)) * 100;
  const tradeSharePct = (bullishPicks.length / Math.max(1, picks.length)) * 100;
  const buyingInflowPct = roundPrice(0.55 * turnoverSharePct + 0.45 * tradeSharePct, 1);
  const sellingOutflowPct = roundPrice(100 - buyingInflowPct, 1);

  const blockDeals: StockInstitutionalDeal[] = deepSnap?.bulkBlockDeals ?? [];
  const blockDealsTotalCr = roundPrice(
    blockDeals.reduce((s, d) => s + (d.valueCr || 0), 0),
    1
  );

  const sources = ['Groww Live NSE All-Stocks Orderbook & Turnover'];
  if (deepSnap?.sources?.length) {
    sources.push(...deepSnap.sources);
  }

  return {
    fetchedAt: new Date().toISOString(),
    marketStatus: instruments.some((i) => i.marketStatus === 'OPEN') ? 'OPEN' : 'CLOSED',
    buyingInflowPct,
    sellingOutflowPct,
    totalUniverseTrades,
    bullishCount: bullishPicks.length,
    bearishCount: bearishPicks.length,
    sectors,
    bullishPool: {
      count: bullishPicks.length,
      buildupLabel: 'LONG BUILDUP',
      topSymbols: bullishPicks.slice(0, 5).map((p) => ({
        symbol: p.symbol,
        sector: p.sector,
        score: p.score,
        price: p.price,
        changePct: p.changePct,
      })),
    },
    bearishPool: {
      count: bearishPicks.length,
      buildupLabel: 'SHORT BUILDUP',
      topSymbols: bearishPicks.slice(0, 5).map((p) => ({
        symbol: p.symbol,
        sector: p.sector,
        score: p.score,
        price: p.price,
        changePct: p.changePct,
      })),
    },
    picks,
    blockDeals,
    blockDealsTotalCr,
    sources,
  };
}
