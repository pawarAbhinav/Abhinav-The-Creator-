import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { BASE_EXCHANGE_HOLIDAYS, getExchangeSessionStatus } from '../shared/marketCalendar';
import {
  computeBollinger,
  computeEMA,
  computeIchimoku,
  computeMACD,
  computeRSI,
  computeSMA,
  computeSupertrend,
  computeSupplyDemandZones,
  computeTraditionalPivotsAuto15,
  computeVolatilityIndex,
  computeVWAP,
  formatNativePrice,
  formatPointDiff,
  getFuturesSymbol,
  getVwapAnchorKey,
  isNonTradableSpotIndex,
} from '../shared/quantEngine';
import { ALL_TIMEFRAMES } from '../shared/types';
import type {
  AlgoTradeRecord,
  CandleBar,
  ExchangeHolidayEntry,
  ExecutionFill,
  MarketInstrument,
  Timeframe,
} from '../shared/types';

interface CandlestickChartProps {
  instrument: MarketInstrument;
  candles: CandleBar[];
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  recentFills?: ExecutionFill[];
  loading?: boolean;
  holidays?: ExchangeHolidayEntry[];
  onBackToSpot?: () => void;
  spotSymbol?: string;
  inspectedTrade?: AlgoTradeRecord | null;
  onClearInspectedTrade?: () => void;
  isFullScreen?: boolean;
  onOpenFullScreen?: () => void;
  onExitFullScreen?: () => void;
  onSwitchToFutures?: (futuresSymbol: string) => void;
  onOpenOptionChain?: () => void;
}

const TIMEFRAMES: Timeframe[] = ALL_TIMEFRAMES;

function formatAxisDateTime(
  unixSec: number,
  timeframe: Timeframe
): { top: string; bottom: string; full: string } {
  const d = new Date(unixSec * 1000);
  const datePart = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
  if (timeframe === '1M') {
    const monthPart = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
    });
    const yearFull = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
    });
    return {
      top: monthPart,
      bottom: yearFull,
      full: `${monthPart} ${yearFull}`,
    };
  }
  if (timeframe === '1D' || timeframe === '1W') {
    const yearPart = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: '2-digit',
    });
    const fullDate = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return {
      top: datePart,
      bottom: `'${yearPart}`,
      full: timeframe === '1W' ? `Wk ${fullDate}` : fullDate,
    };
  }
  const timePart = d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return {
    top: timePart,
    bottom: datePart,
    full: `${datePart} ${timePart} IST`,
  };
}

function formatTradeDateTimeIST(iso: string | null | undefined): string {
  if (!iso) return 'Live Ongoing';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })} IST`;
}

function formatPriceLabel(val: number): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '0.00';
  if (Math.abs(val) >= 1000) return val.toFixed(0);
  if (Math.abs(val) < 10) return val.toFixed(4);
  return val.toFixed(2);
}

function findNearestCandleIdx(visibleCandles: CandleBar[], isoTime: string | null): number | null {
  if (!isoTime || visibleCandles.length === 0) return null;
  const targetSec = Math.floor(Date.parse(isoTime) / 1000);
  if (!Number.isFinite(targetSec)) return null;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < visibleCandles.length; i++) {
    const dist = Math.abs(visibleCandles[i].time - targetSec);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  instrument,
  candles,
  timeframe,
  onTimeframeChange,
  recentFills = [],
  loading = false,
  holidays = BASE_EXCHANGE_HOLIDAYS,
  onBackToSpot,
  spotSymbol,
  inspectedTrade = null,
  onClearInspectedTrade,
  isFullScreen = false,
  onOpenFullScreen,
  onExitFullScreen,
  onSwitchToFutures,
  onOpenOptionChain,
}) => {
  const clipUid = useId().replace(/:/g, '');
  const plotClipId = `plot-clip-${clipUid}`;
  const rsiClipId = `rsi-clip-${clipUid}`;
  const macdClipId = `macd-clip-${clipUid}`;
  const volIdxClipId = `volidx-clip-${clipUid}`;

  const [showEMA, setShowEMA] = useState(true);
  const [showSMA, setShowSMA] = useState(false);
  const [showVWAP, setShowVWAP] = useState(true);
  const [showBB, setShowBB] = useState(true);
  const [showSupertrend, setShowSupertrend] = useState(true);
  const [showIchimoku, setShowIchimoku] = useState(true);
  const [showPivots, setShowPivots] = useState(true);
  const [showSupplyDemand, setShowSupplyDemand] = useState(true);
  const [showVolSMA, setShowVolSMA] = useState(true);
  const [showRSI, setShowRSI] = useState(true);
  const [showMACD, setShowMACD] = useState(true);
  const [showVolatility, setShowVolatility] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Interactive Time (X) & Price (Y) Zoom + Scroll/Pan State
  const [visibleCount, setVisibleCount] = useState<number>(80);
  const [endOffset, setEndOffset] = useState<number>(0);
  const [priceZoom, setPriceZoom] = useState<number>(1);
  const [priceOffset, setPriceOffset] = useState<number>(0);

  const MIN_VISIBLE_BARS = 6;
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    mode: 'NONE' | 'PLOT' | 'PRICE_AXIS';
    startX: number;
    startY: number;
    startEndOffset: number;
    startPriceOffset: number;
    startPriceZoom: number;
  }>({
    mode: 'NONE',
    startX: 0,
    startY: 0,
    startEndOffset: 0,
    startPriceOffset: 0,
    startPriceZoom: 1,
  });

  // Reset pan/zoom cleanly when switching instrument or timeframe
  useEffect(() => {
    setVisibleCount(80);
    setEndOffset(0);
    setPriceZoom(1);
    setPriceOffset(0);
    setHoverIdx(null);
  }, [instrument.symbol, timeframe]);

  const activeTrade =
    inspectedTrade && inspectedTrade.symbol === instrument.symbol ? inspectedTrade : null;

  const totalCandles = candles.length;
  const clampedVisibleCount = Math.max(
    Math.min(MIN_VISIBLE_BARS, Math.max(totalCandles, 1)),
    Math.min(visibleCount, Math.max(totalCandles, 1))
  );
  const maxEndOffset = Math.max(0, totalCandles - clampedVisibleCount);
  const clampedEndOffset = Math.max(0, Math.min(endOffset, maxEndOffset));
  const sliceEnd = totalCandles - clampedEndOffset;
  const sliceStart = Math.max(0, sliceEnd - clampedVisibleCount);

  // Compute all indicators on full series so zooming/panning never distorts calculations
  const fullIndicators = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const volumes = candles.map((c) => c.volume);
    return {
      ema9: computeEMA(closes, 9),
      ema21: computeEMA(closes, 21),
      sma50: computeSMA(closes, 50),
      bb: computeBollinger(closes, 20, 2),
      rsi: computeRSI(closes, 14),
      supertrend: computeSupertrend(candles, 10, 3),
      macd: computeMACD(closes, 12, 26, 9),
      ichimoku: computeIchimoku(candles, 9, 26, 52, 26),
      volatilityIdx: computeVolatilityIndex(candles, timeframe, 14),
      pivots15: computeTraditionalPivotsAuto15(candles, 15),
      supplyDemand: computeSupplyDemandZones(candles),
      volSma9: computeSMA(volumes, 9),
      vwap: computeVWAP(candles, timeframe),
    };
  }, [candles, timeframe]);

  const visibleCandles = useMemo(
    () => candles.slice(sliceStart, sliceEnd),
    [candles, sliceStart, sliceEnd]
  );

  const indicators = useMemo(
    () => ({
      ema9: fullIndicators.ema9.slice(sliceStart, sliceEnd),
      ema21: fullIndicators.ema21.slice(sliceStart, sliceEnd),
      sma50: fullIndicators.sma50.slice(sliceStart, sliceEnd),
      bb: {
        upper: fullIndicators.bb.upper.slice(sliceStart, sliceEnd),
        middle: fullIndicators.bb.middle.slice(sliceStart, sliceEnd),
        lower: fullIndicators.bb.lower.slice(sliceStart, sliceEnd),
      },
      rsi: fullIndicators.rsi.slice(sliceStart, sliceEnd),
      supertrend: {
        supertrend: fullIndicators.supertrend.supertrend.slice(sliceStart, sliceEnd),
        direction: fullIndicators.supertrend.direction.slice(sliceStart, sliceEnd),
      },
      macd: {
        macd: fullIndicators.macd.macd.slice(sliceStart, sliceEnd),
        signal: fullIndicators.macd.signal.slice(sliceStart, sliceEnd),
        histogram: fullIndicators.macd.histogram.slice(sliceStart, sliceEnd),
      },
      ichimoku: {
        tenkan: fullIndicators.ichimoku.tenkan.slice(sliceStart, sliceEnd),
        kijun: fullIndicators.ichimoku.kijun.slice(sliceStart, sliceEnd),
        senkouA: fullIndicators.ichimoku.senkouA.slice(sliceStart, sliceEnd),
        senkouB: fullIndicators.ichimoku.senkouB.slice(sliceStart, sliceEnd),
      },
      volatilityIdx: fullIndicators.volatilityIdx.slice(sliceStart, sliceEnd),
      volSma9: fullIndicators.volSma9.slice(sliceStart, sliceEnd),
      vwap: fullIndicators.vwap.slice(sliceStart, sliceEnd),
      pivots15: fullIndicators.pivots15,
      supplyDemand: fullIndicators.supplyDemand,
    }),
    [fullIndicators, sliceStart, sliceEnd]
  );

  // Stacked sub-panes layout
  const subPaneOrder = useMemo(() => {
    const list: Array<'RSI' | 'MACD' | 'VOLATILITY'> = [];
    if (showRSI) list.push('RSI');
    if (showMACD) list.push('MACD');
    if (showVolatility) list.push('VOLATILITY');
    return list;
  }, [showRSI, showMACD, showVolatility]);

  const width = isFullScreen ? 1360 : 940;
  const padLeft = 80; // Left-hand (LH) price scale gutter
  const padRight = 18;
  const padTop = 18;
  const priceHeight = isFullScreen
    ? subPaneOrder.length > 0
      ? 440
      : 540
    : subPaneOrder.length > 0
    ? 280
    : 370;
  const subPaneHeight = isFullScreen ? 88 : 76;
  const totalSubPanesHeight = subPaneOrder.length * subPaneHeight;
  const subPanesBottom = priceHeight + totalSubPanesHeight;
  const xAxisHeight = 36;
  const totalHeight = subPanesBottom + xAxisHeight;
  const chartW = width - padLeft - padRight;
  const plotBottom = priceHeight - 10;

  const paneYOffset = (pane: 'RSI' | 'MACD' | 'VOLATILITY') => {
    const idx = subPaneOrder.indexOf(pane);
    return idx === -1 ? -1 : priceHeight + idx * subPaneHeight;
  };

  const { autoMinPrice, autoMaxPrice, maxVol } = useMemo(() => {
    if (visibleCandles.length === 0) {
      return { autoMinPrice: 0, autoMaxPrice: 1, maxVol: 1 };
    }
    let minP =
      clampedEndOffset === 0 && Number.isFinite(instrument.price) ? instrument.price : Infinity;
    let maxP =
      clampedEndOffset === 0 && Number.isFinite(instrument.price) ? instrument.price : -Infinity;
    let maxV = 1;
    visibleCandles.forEach((c, i) => {
      minP = Math.min(minP, c.low);
      maxP = Math.max(maxP, c.high);
      maxV = Math.max(maxV, c.volume);
      if (showVolSMA) {
        const vs = indicators.volSma9[i];
        if (vs !== null) maxV = Math.max(maxV, vs);
      }
      if (showVWAP) {
        const vw = indicators.vwap[i];
        if (vw !== null) {
          minP = Math.min(minP, vw);
          maxP = Math.max(maxP, vw);
        }
      }
      if (showBB) {
        const u = indicators.bb.upper[i];
        const l = indicators.bb.lower[i];
        if (u !== null) maxP = Math.max(maxP, u);
        if (l !== null) minP = Math.min(minP, l);
      }
      if (showSupertrend) {
        const st = indicators.supertrend.supertrend[i];
        if (st !== null) {
          minP = Math.min(minP, st);
          maxP = Math.max(maxP, st);
        }
      }
      if (showIchimoku) {
        const sA = indicators.ichimoku.senkouA[i];
        const sB = indicators.ichimoku.senkouB[i];
        if (sA !== null) {
          minP = Math.min(minP, sA);
          maxP = Math.max(maxP, sA);
        }
        if (sB !== null) {
          minP = Math.min(minP, sB);
          maxP = Math.max(maxP, sB);
        }
      }
    });

    if (activeTrade) {
      minP = Math.min(minP, activeTrade.entryPrice, activeTrade.stopLossPrice, activeTrade.takeProfitPrice);
      maxP = Math.max(maxP, activeTrade.entryPrice, activeTrade.stopLossPrice, activeTrade.takeProfitPrice);
      if (activeTrade.exitPrice !== null) {
        minP = Math.min(minP, activeTrade.exitPrice);
        maxP = Math.max(maxP, activeTrade.exitPrice);
      }
      if (activeTrade.demandZone) {
        minP = Math.min(minP, activeTrade.demandZone.low);
        maxP = Math.max(maxP, activeTrade.demandZone.high);
      }
      if (activeTrade.supplyZone) {
        minP = Math.min(minP, activeTrade.supplyZone.low);
        maxP = Math.max(maxP, activeTrade.supplyZone.high);
      }
    }

    const span = Math.max(maxP - minP, maxP * 0.002);
    return {
      autoMinPrice: minP - span * 0.08,
      autoMaxPrice: maxP + span * 0.08,
      maxVol: maxV,
    };
  }, [
    visibleCandles,
    indicators,
    showBB,
    showSupertrend,
    showIchimoku,
    showVolSMA,
    showVWAP,
    instrument.price,
    clampedEndOffset,
    activeTrade,
  ]);

  const { minPrice, maxPrice, autoSpan } = useMemo(() => {
    const baseSpan = Math.max(autoMaxPrice - autoMinPrice, 1e-6);
    const mid = (autoMinPrice + autoMaxPrice) / 2 + priceOffset;
    const halfSpan = baseSpan / 2 / Math.max(0.25, Math.min(6, priceZoom));
    return {
      minPrice: mid - halfSpan,
      maxPrice: mid + halfSpan,
      autoSpan: baseSpan,
    };
  }, [autoMinPrice, autoMaxPrice, priceZoom, priceOffset]);

  const xForIdx = (i: number) =>
    padLeft + ((i + 0.5) / Math.max(visibleCandles.length, 1)) * chartW;
  const yForPrice = (p: number) =>
    padTop + ((maxPrice - p) / Math.max(maxPrice - minPrice, 1e-6)) * (plotBottom - padTop);

  const buildLinePath = (series: (number | null)[]) => {
    let d = '';
    series.forEach((val, i) => {
      if (val === null) return;
      const x = xForIdx(i);
      const y = yForPrice(val);
      d += d === '' ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return d;
  };

  // Segmented Supertrend paths split by bullish (+1) and bearish (-1)
  const supertrendPaths = useMemo(() => {
    const segments: Array<{ dir: 1 | -1; d: string }> = [];
    let currentDir: 1 | -1 | null = null;
    let currentPath = '';
    const { supertrend, direction } = indicators.supertrend;
    for (let i = 0; i < supertrend.length; i++) {
      const val = supertrend[i];
      const dir = direction[i];
      if (val === null || dir === null) {
        if (currentPath && currentDir !== null) {
          segments.push({ dir: currentDir, d: currentPath });
        }
        currentDir = null;
        currentPath = '';
        continue;
      }
      const x = xForIdx(i);
      const y = yForPrice(val);
      if (currentDir !== dir) {
        if (currentPath && currentDir !== null) {
          segments.push({ dir: currentDir, d: currentPath });
        }
        currentDir = dir;
        currentPath = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        currentPath += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
      }
    }
    if (currentPath && currentDir !== null) {
      segments.push({ dir: currentDir, d: currentPath });
    }
    return segments;
  }, [indicators.supertrend, minPrice, maxPrice, visibleCandles.length]);

  // Session-anchored VWAP paths split cleanly on anchor resets (no cross-session jump lines)
  const { vwapPaths, lastVwapPoint } = useMemo(() => {
    const segments: string[] = [];
    let currentKey = '';
    let currentPath = '';
    let lastPt: { x: number; y: number; val: number } | null = null;
    for (let i = 0; i < visibleCandles.length; i++) {
      const val = indicators.vwap[i];
      if (val === null || !Number.isFinite(val)) continue;
      const key = getVwapAnchorKey(visibleCandles[i].time, timeframe);
      const x = xForIdx(i);
      const y = yForPrice(val);
      if (key !== currentKey) {
        if (currentPath) segments.push(currentPath);
        currentKey = key;
        currentPath = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        currentPath += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      lastPt = { x, y, val };
    }
    if (currentPath) segments.push(currentPath);
    return { vwapPaths: segments, lastVwapPoint: lastPt };
  }, [indicators.vwap, visibleCandles, timeframe, minPrice, maxPrice]);

  // Ichimoku Kumo Cloud segments (filled polygons colored bullish vs bearish)
  const ichimokuCloudPolygons = useMemo(() => {
    const polys: Array<{ bullish: boolean; points: string }> = [];
    const { senkouA, senkouB } = indicators.ichimoku;
    for (let i = 0; i < senkouA.length - 1; i++) {
      const a1 = senkouA[i];
      const b1 = senkouB[i];
      const a2 = senkouA[i + 1];
      const b2 = senkouB[i + 1];
      if (a1 === null || b1 === null || a2 === null || b2 === null) continue;
      const x1 = xForIdx(i);
      const x2 = xForIdx(i + 1);
      const ya1 = yForPrice(a1);
      const yb1 = yForPrice(b1);
      const ya2 = yForPrice(a2);
      const yb2 = yForPrice(b2);
      const bullish = (a1 + a2) / 2 >= (b1 + b2) / 2;
      polys.push({
        bullish,
        points: `${x1.toFixed(1)},${ya1.toFixed(1)} ${x2.toFixed(1)},${ya2.toFixed(1)} ${x2.toFixed(
          1
        )},${yb2.toFixed(1)} ${x1.toFixed(1)},${yb1.toFixed(1)}`,
      });
    }
    return polys;
  }, [indicators.ichimoku, minPrice, maxPrice, visibleCandles.length]);

  // Volume SMA 9 Path aligned over bottom volume bars
  const volSmaPath = useMemo(() => {
    let d = '';
    indicators.volSma9.forEach((v, i) => {
      if (v === null) return;
      const x = xForIdx(i);
      const volH = (v / Math.max(maxVol, 1)) * 42;
      const y = plotBottom - volH;
      d += d === '' ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return d;
  }, [indicators.volSma9, maxVol, visibleCandles.length, plotBottom]);

  // RSI Sub-pane Path
  const buildRSIPath = (series: (number | null)[], yTopOffset: number) => {
    let d = '';
    const innerTop = yTopOffset + 14;
    const innerH = subPaneHeight - 22;
    series.forEach((val, i) => {
      if (val === null) return;
      const x = xForIdx(i);
      const y = innerTop + ((100 - val) / 100) * innerH;
      d += d === '' ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return d;
  };

  // MACD Sub-pane Scale & Paths
  const macdScale = useMemo(() => {
    let absMax = 1e-4;
    for (let i = 0; i < visibleCandles.length; i++) {
      const m = indicators.macd.macd[i];
      const s = indicators.macd.signal[i];
      const h = indicators.macd.histogram[i];
      if (m !== null) absMax = Math.max(absMax, Math.abs(m));
      if (s !== null) absMax = Math.max(absMax, Math.abs(s));
      if (h !== null) absMax = Math.max(absMax, Math.abs(h));
    }
    return absMax * 1.15;
  }, [indicators.macd, visibleCandles.length]);

  // Volatility Index Sub-pane Scale
  const volIdxScale = useMemo(() => {
    let minV = Infinity;
    let maxV = -Infinity;
    for (const v of indicators.volatilityIdx) {
      if (v === null) continue;
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return { min: 10, max: 40 };
    const pad = Math.max(1.5, (maxV - minV) * 0.15);
    return { min: Math.max(0, minV - pad), max: maxV + pad };
  }, [indicators.volatilityIdx]);

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCandles.length
      ? hoverIdx
      : visibleCandles.length - 1;
  const activeBar = activeIdx >= 0 ? visibleCandles[activeIdx] : undefined;
  const activeRsi = activeIdx >= 0 ? (indicators.rsi[activeIdx] ?? null) : null;
  const activeEma9 = activeIdx >= 0 ? (indicators.ema9[activeIdx] ?? null) : null;
  const activeEma21 = activeIdx >= 0 ? (indicators.ema21[activeIdx] ?? null) : null;
  const activeSt = activeIdx >= 0 ? (indicators.supertrend.supertrend[activeIdx] ?? null) : null;
  const activeStDir = activeIdx >= 0 ? (indicators.supertrend.direction[activeIdx] ?? null) : null;
  const activeMacd = activeIdx >= 0 ? (indicators.macd.macd[activeIdx] ?? null) : null;
  const activeMacdSig = activeIdx >= 0 ? (indicators.macd.signal[activeIdx] ?? null) : null;
  const activeVix = activeIdx >= 0 ? (indicators.volatilityIdx[activeIdx] ?? null) : null;
  const activeVolSma9 = activeIdx >= 0 ? (indicators.volSma9[activeIdx] ?? null) : null;
  const activeVwap = activeIdx >= 0 ? (indicators.vwap[activeIdx] ?? null) : null;

  const candleWidth = Math.max(
    2,
    Math.min(14, (chartW / Math.max(visibleCandles.length, 1)) * 0.64)
  );

  const priceTicks = useMemo(() => {
    const ticks: number[] = [];
    const steps = 6;
    for (let s = 0; s <= steps; s++) {
      ticks.push(minPrice + ((maxPrice - minPrice) * s) / steps);
    }
    return ticks;
  }, [minPrice, maxPrice]);

  // Evenly spaced Date & Time X-axis ticks aligned directly under candlesticks
  const xTimeTicks = useMemo(() => {
    if (visibleCandles.length === 0) return [];
    const targetTicks = visibleCandles.length <= 20 ? 5 : 8;
    const step = Math.max(1, Math.floor(visibleCandles.length / targetTicks));
    const ticks: Array<{ idx: number; x: number; top: string; bottom: string }> = [];
    for (let i = Math.floor(step / 2); i < visibleCandles.length; i += step) {
      const fmt = formatAxisDateTime(visibleCandles[i].time, timeframe);
      ticks.push({
        idx: i,
        x: xForIdx(i),
        top: fmt.top,
        bottom: fmt.bottom,
      });
    }
    return ticks;
  }, [visibleCandles, timeframe, chartW]);

  const symbolFills = useMemo(
    () => recentFills.filter((f) => f.symbol === instrument.symbol).slice(0, 6),
    [recentFills, instrument.symbol]
  );

  // Entry/Exit candle indices when inspecting an algo trade
  const inspectedEntryBarIdx = useMemo(
    () => (activeTrade ? findNearestCandleIdx(visibleCandles, activeTrade.entryTime) : null),
    [activeTrade, visibleCandles]
  );
  const inspectedExitBarIdx = useMemo(
    () =>
      activeTrade && activeTrade.status === 'CLOSED'
        ? findNearestCandleIdx(visibleCandles, activeTrade.exitTime)
        : null,
    [activeTrade, visibleCandles]
  );

  // Zoom / Pan Helper Actions
  const zoomTime = (factor: number) => {
    if (totalCandles <= 1) return;
    const minBars = Math.min(MIN_VISIBLE_BARS, totalCandles);
    setVisibleCount((prev) => {
      const base = Math.max(minBars, Math.min(totalCandles, prev));
      const raw = Math.round(base * factor);
      const next =
        raw === base ? (factor < 1 ? base - 1 : base + 1) : raw;
      return Math.max(minBars, Math.min(totalCandles, next));
    });
  };

  const panTime = (barsDelta: number) => {
    setEndOffset((prev) => Math.max(0, Math.min(maxEndOffset, prev + barsDelta)));
  };

  const zoomPrice = (factor: number) => {
    setPriceZoom((prev) => Math.max(0.25, Math.min(6, Number((prev * factor).toFixed(3)))));
  };

  const scrollPrice = (direction: 1 | -1) => {
    const currentSpan = autoSpan / Math.max(0.25, priceZoom);
    setPriceOffset((prev) => prev + direction * currentSpan * 0.14);
  };

  const resetView = () => {
    setVisibleCount(Math.min(80, Math.max(totalCandles, MIN_VISIBLE_BARS)));
    setEndOffset(0);
    setPriceZoom(1);
    setPriceOffset(0);
  };

  const isModifiedView =
    clampedEndOffset > 0 ||
    Math.abs(priceZoom - 1) > 0.01 ||
    Math.abs(priceOffset) > 1e-6 ||
    (totalCandles > MIN_VISIBLE_BARS && clampedVisibleCount !== Math.min(80, totalCandles));

  const latestWheelStateRef = useRef({
    totalCandles,
    maxEndOffset,
    autoSpan,
    priceZoom,
    clampedVisibleCount,
    clampedEndOffset,
    chartW,
  });
  latestWheelStateRef.current = {
    totalCandles,
    maxEndOffset,
    autoSpan,
    priceZoom,
    clampedVisibleCount,
    clampedEndOffset,
    chartW,
  };

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      const {
        totalCandles: tot,
        maxEndOffset: maxOff,
        autoSpan: span,
        priceZoom: pz,
        clampedVisibleCount: curVisible,
        clampedEndOffset: curEndOff,
        chartW: curChartW,
      } = latestWheelStateRef.current;
      if (tot <= 1) return;
      e.preventDefault();

      const targetEl = svgRef.current || container;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = ((e.clientX - rect.left) / rect.width) * width;

      // Normalize delta across mouse wheels (pixels / lines / pages)
      const deltaNorm =
        e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
      const deltaXNorm =
        e.deltaMode === 1 ? e.deltaX * 32 : e.deltaMode === 2 ? e.deltaX * 240 : e.deltaX;

      // Left-Hand (LH) Price Gutter: wheel zooms price scale; Shift+wheel scrolls vertically
      if (relX <= padLeft) {
        if (e.shiftKey) {
          const curSpan = span / Math.max(0.25, pz);
          setPriceOffset((prev) => prev + (deltaNorm < 0 ? 1 : -1) * curSpan * 0.1);
        } else {
          const clamped = Math.max(-220, Math.min(220, deltaNorm));
          const factor = Math.exp(-clamped * 0.0022);
          setPriceZoom((prev) => Math.max(0.25, Math.min(6, Number((prev * factor).toFixed(3)))));
        }
        return;
      }

      // Horizontal trackpad swipe or Shift+Wheel pans left/right along timeline
      if (Math.abs(deltaXNorm) > Math.abs(deltaNorm) || e.shiftKey) {
        const delta = Math.abs(deltaXNorm) > Math.abs(deltaNorm) ? deltaXNorm : deltaNorm;
        const barStep = Math.max(1, Math.round(curVisible * 0.1));
        setEndOffset((prev) =>
          Math.max(0, Math.min(maxOff, prev + (delta < 0 ? barStep : -barStep)))
        );
        return;
      }

      // Alt+Wheel scrolls price axis vertically
      if (e.altKey) {
        const curSpan = span / Math.max(0.25, pz);
        setPriceOffset((prev) => prev + (deltaNorm < 0 ? 1 : -1) * curSpan * 0.1);
        return;
      }

      // Default Mouse Roller over Chart: Smooth Cursor-Anchored Time Zoom In (up) & Zoom Out (down)
      if (deltaNorm === 0) return;
      const minBars = Math.min(MIN_VISIBLE_BARS, tot);
      const clampedDelta = Math.max(-220, Math.min(220, deltaNorm));
      const factor = Math.exp(clampedDelta * 0.0024);
      let nextVisible = Math.round(curVisible * factor);
      if (nextVisible === curVisible) {
        nextVisible = deltaNorm < 0 ? curVisible - 1 : curVisible + 1;
      }
      nextVisible = Math.max(minBars, Math.min(tot, nextVisible));
      if (nextVisible === curVisible) return;

      const frac = Math.max(0, Math.min(1, (relX - padLeft) / Math.max(curChartW, 1)));
      const nextMaxOff = Math.max(0, tot - nextVisible);

      setVisibleCount(nextVisible);
      if (curEndOff === 0 && frac >= 0.85) {
        setEndOffset(0);
      } else {
        const oldSliceEnd = tot - curEndOff;
        const oldSliceStart = oldSliceEnd - curVisible;
        const cursorBar = oldSliceStart + frac * curVisible;
        const nextSliceEnd = cursorBar + (1 - frac) * nextVisible;
        const nextEndOff = Math.round(tot - nextSliceEnd);
        setEndOffset(Math.max(0, Math.min(nextMaxOff, nextEndOff)));
      }
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [width, padLeft]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (visibleCandles.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: relX <= padLeft ? 'PRICE_AXIS' : 'PLOT',
      startX: e.clientX,
      startY: e.clientY,
      startEndOffset: clampedEndOffset,
      startPriceOffset: priceOffset,
      startPriceZoom: priceZoom,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (visibleCandles.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;

    if (dragRef.current.mode === 'PRICE_AXIS') {
      const dy = e.clientY - dragRef.current.startY;
      const factor = Math.exp(-dy * 0.008);
      setPriceZoom(
        Math.max(0.25, Math.min(6, Number((dragRef.current.startPriceZoom * factor).toFixed(3))))
      );
      return;
    }

    if (dragRef.current.mode === 'PLOT') {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const pxPerBar = (rect.width * (chartW / width)) / Math.max(visibleCandles.length, 1);
      const barsMoved = Math.round(dx / Math.max(pxPerBar, 1));
      setEndOffset(Math.max(0, Math.min(maxEndOffset, dragRef.current.startEndOffset + barsMoved)));

      const currentSpan = autoSpan / Math.max(0.25, priceZoom);
      const plotPxH = rect.height * ((plotBottom - padTop) / totalHeight);
      const pricePerPx = currentSpan / Math.max(plotPxH, 1);
      setPriceOffset(dragRef.current.startPriceOffset + dy * pricePerPx);
      return;
    }

    const idx = Math.floor(((relX - padLeft) / chartW) * visibleCandles.length);
    if (idx >= 0 && idx < visibleCandles.length) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const mode = dragRef.current.mode;
    const dist = Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY);
    if (mode !== 'NONE') {
      dragRef.current.mode = 'NONE';
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
      if (mode === 'PLOT' && dist <= 4 && !isFullScreen && onOpenFullScreen) {
        onOpenFullScreen();
      }
    }
  };

  const currentPriceY = yForPrice(instrument.price);
  const clampedCurrentPriceY = Math.max(padTop + 9, Math.min(plotBottom - 9, currentPriceY));
  const hoverAxisLabel =
    hoverIdx !== null && activeBar ? formatAxisDateTime(activeBar.time, timeframe) : null;

  const rsiY = paneYOffset('RSI');
  const macdY = paneYOffset('MACD');
  const volIdxY = paneYOffset('VOLATILITY');

  const indicatorToggleBtn = (
    label: string,
    active: boolean,
    onClick: () => void,
    activeStyle: string
  ) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
        active
          ? activeStyle
          : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {onBackToSpot && (
            <button
              type="button"
              onClick={onBackToSpot}
              className="px-2 py-1 text-xs font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap"
            >
              ← {spotSymbol || 'Spot'} Chart
            </button>
          )}
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {instrument.symbol}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {instrument.name} · {instrument.exchange} ·{' '}
            {(() => {
              const sess = getExchangeSessionStatus(instrument.exchange, new Date(), holidays);
              return (
                <>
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
                  <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-slate-400">
                    {' '}
                    ({sess.todayHoursAMPM}
                    {sess.activeHoliday ? ` · ${sess.activeHoliday.name}` : ''})
                  </span>
                </>
              );
            })()}
          </span>
          <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-white">
            {formatNativePrice(instrument.price, instrument.nativeCurrency)}
          </span>
          <span
            className={`font-mono tabular-nums text-xs font-medium whitespace-nowrap ${
              (instrument.change ?? instrument.changePct ?? 0) >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatPointDiff(instrument.change, instrument.price, instrument.prevClose)} (
            {(instrument.changePct ?? 0) >= 0 ? '+' : ''}
            {(instrument.changePct ?? 0).toFixed(2)}%)
          </span>
          {isNonTradableSpotIndex(instrument) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                Main Benchmark · Non-Tradable Spot (SEBI)
              </span>
              {onSwitchToFutures && (
                <button
                  type="button"
                  onClick={() => onSwitchToFutures(getFuturesSymbol(instrument.symbol))}
                  className="px-2 py-0.5 rounded bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-[10px] font-semibold text-blue-700 dark:text-blue-300 whitespace-nowrap"
                >
                  Trade {getFuturesSymbol(instrument.symbol)} Futures
                </button>
              )}
              {onOpenOptionChain && (
                <button
                  type="button"
                  onClick={onOpenOptionChain}
                  className="px-2 py-0.5 rounded bg-indigo-600/15 hover:bg-indigo-600/25 border border-indigo-500/30 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap"
                >
                  Options CE/PE
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Timeframes */}
          <div
            className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800"
            role="group"
            aria-label="Chart timeframes"
          >
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                title={`Timeframe ${tf}`}
                className={`px-2 py-1 text-[11px] font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* All Technical Indicator Toggles */}
          <div className="flex flex-wrap items-center gap-1">
            {indicatorToggleBtn(
              'Supertrend',
              showSupertrend,
              () => setShowSupertrend((v) => !v),
              'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
            )}
            {indicatorToggleBtn(
              'Supply/Demand',
              showSupplyDemand,
              () => setShowSupplyDemand((v) => !v),
              'border-teal-500/40 bg-teal-500/10 text-teal-600 dark:text-teal-400'
            )}
            {indicatorToggleBtn(
              'Ichimoku',
              showIchimoku,
              () => setShowIchimoku((v) => !v),
              'border-cyan-500/40 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400'
            )}
            {indicatorToggleBtn(
              'Pivots Auto 15',
              showPivots,
              () => setShowPivots((v) => !v),
              'border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400'
            )}
            {indicatorToggleBtn(
              'Vol SMA 9',
              showVolSMA,
              () => setShowVolSMA((v) => !v),
              'border-yellow-500/40 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400'
            )}
            {indicatorToggleBtn(
              'VWAP',
              showVWAP,
              () => setShowVWAP((v) => !v),
              'border-pink-500/40 bg-pink-500/10 text-pink-600 dark:text-pink-400'
            )}
            {indicatorToggleBtn(
              'EMA 9/21',
              showEMA,
              () => setShowEMA((v) => !v),
              'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
            )}
            {indicatorToggleBtn(
              'SMA 50',
              showSMA,
              () => setShowSMA((v) => !v),
              'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
            )}
            {indicatorToggleBtn(
              'Bollinger',
              showBB,
              () => setShowBB((v) => !v),
              'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
            )}
            {indicatorToggleBtn(
              'RSI 14',
              showRSI,
              () => setShowRSI((v) => !v),
              'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
            )}
            {indicatorToggleBtn(
              'MACD',
              showMACD,
              () => setShowMACD((v) => !v),
              'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400'
            )}
            {indicatorToggleBtn(
              'Volatility Index',
              showVolatility,
              () => setShowVolatility((v) => !v),
              'border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400'
            )}
          </div>
        </div>
      </div>

      {/* Inspected Algo Trade Details Banner (Entry/Exit Date & Time, Prices, Stop Loss & SL Hit, S/D Zones) */}
      {activeTrade && (
        <div
          className={`mt-3 rounded-lg border p-3 text-xs ${
            activeTrade.stopLossHit
              ? 'bg-rose-500/10 border-rose-500/40'
              : activeTrade.status === 'OPEN'
              ? 'bg-blue-500/10 border-blue-500/40'
              : 'bg-emerald-500/10 border-emerald-500/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-700/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900 dark:text-white">
                {activeTrade.strategyName}
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                #{activeTrade.id} · Qty {activeTrade.quantity}
              </span>
              <span
                className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                  activeTrade.side === 'LONG'
                    ? 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-600/20 text-rose-700 dark:text-rose-300'
                }`}
              >
                {activeTrade.side}
              </span>
              {activeTrade.status === 'OPEN' ? (
                <span className="px-2 py-0.5 rounded font-semibold text-[11px] bg-blue-600 text-white">
                  ONGOING LIVE TRADE
                </span>
              ) : activeTrade.stopLossHit ? (
                <span className="px-2 py-0.5 rounded font-semibold text-[11px] bg-rose-600 text-white">
                  STOP LOSS HIT
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded font-semibold text-[11px] bg-emerald-600 text-white">
                  {activeTrade.exitReason.replace(/_/g, ' ')}
                </span>
              )}
            </div>
            {onClearInspectedTrade && (
              <button
                type="button"
                onClick={onClearInspectedTrade}
                className="flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800"
              >
                <X className="w-3 h-3" />
                <span>Clear Trade Overlay</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 font-mono tabular-nums">
            <div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                Entry Price &amp; Time
              </div>
              <div className="font-semibold text-sky-700 dark:text-sky-300">
                {formatNativePrice(activeTrade.entryPrice, activeTrade.nativeCurrency)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {formatTradeDateTimeIST(activeTrade.entryTime)}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                {activeTrade.status === 'OPEN' ? 'Live Price' : 'Exit Price & Time'}
              </div>
              <div
                className={`font-semibold ${
                  activeTrade.stopLossHit
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {formatNativePrice(
                  activeTrade.exitPrice ?? activeTrade.currentPrice,
                  activeTrade.nativeCurrency
                )}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {activeTrade.status === 'OPEN'
                  ? 'Tracking Live Tick'
                  : formatTradeDateTimeIST(activeTrade.exitTime)}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                Stop Loss {activeTrade.stopLossHit ? '(HIT)' : '(Armed)'}
              </div>
              <div className="font-semibold text-rose-600 dark:text-rose-400">
                {formatNativePrice(activeTrade.stopLossPrice, activeTrade.nativeCurrency)}
                {activeTrade.stopLossHit ? ' ✕ HIT' : ''}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Trail: {formatNativePrice(activeTrade.trailingStopPrice, activeTrade.nativeCurrency)}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                Take Profit Target
              </div>
              <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                {formatNativePrice(activeTrade.takeProfitPrice, activeTrade.nativeCurrency)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Status: {activeTrade.exitReason.replace(/_/g, ' ')}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                Demand Zone
              </div>
              <div className="font-semibold text-teal-600 dark:text-teal-400">
                {activeTrade.demandZone
                  ? `${formatPriceLabel(activeTrade.demandZone.low)} – ${formatPriceLabel(
                      activeTrade.demandZone.high
                    )}`
                  : 'Auto Chart Zone'}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                Supply Zone
              </div>
              <div className="font-semibold text-orange-600 dark:text-orange-400">
                {activeTrade.supplyZone
                  ? `${formatPriceLabel(activeTrade.supplyZone.low)} – ${formatPriceLabel(
                      activeTrade.supplyZone.high
                    )}`
                  : 'Auto Chart Zone'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OHLCV Readout + Zoom & Scroll Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2">
        {activeBar ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-slate-700 dark:text-slate-200 font-semibold">
              {formatAxisDateTime(activeBar.time, timeframe).full}
            </span>
            <span>
              O <strong className="text-slate-800 dark:text-slate-200">{activeBar.open}</strong>
            </span>
            <span>
              H <strong className="text-slate-800 dark:text-slate-200">{activeBar.high}</strong>
            </span>
            <span>
              L <strong className="text-slate-800 dark:text-slate-200">{activeBar.low}</strong>
            </span>
            <span>
              C <strong className="text-slate-800 dark:text-slate-200">{activeBar.close}</strong>
            </span>
            <span>
              Vol{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {(activeBar.volume ?? 0).toLocaleString()}
              </strong>
            </span>
            {showVolSMA && activeVolSma9 != null && (
              <span className="text-yellow-600 dark:text-yellow-400">
                VolSMA9 {Math.round(activeVolSma9).toLocaleString()}
              </span>
            )}
            {showSupertrend && activeSt != null && (
              <span
                className={
                  activeStDir === 1
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                ST {formatPriceLabel(activeSt)} ({activeStDir === 1 ? 'BUY' : 'SELL'})
              </span>
            )}
            {showPivots && indicators.pivots15 && (
              <span className="text-orange-600 dark:text-orange-400">
                PP15 {formatPriceLabel(indicators.pivots15.pp)}
              </span>
            )}
            {showVWAP && activeVwap != null && (
              <span className="text-pink-600 dark:text-pink-400 font-semibold">
                VWAP {formatPriceLabel(activeVwap)}
              </span>
            )}
            {showEMA && activeEma9 != null && (
              <span className="text-blue-600 dark:text-blue-400">EMA9 {activeEma9.toFixed(2)}</span>
            )}
            {showEMA && activeEma21 != null && (
              <span className="text-amber-600 dark:text-amber-400">
                EMA21 {activeEma21.toFixed(2)}
              </span>
            )}
            {showRSI && activeRsi != null && (
              <span className="text-emerald-600 dark:text-emerald-400">
                RSI {activeRsi.toFixed(1)}
              </span>
            )}
            {showMACD && activeMacd != null && (
              <span className="text-sky-600 dark:text-sky-400">
                MACD {activeMacd.toFixed(2)} / {activeMacdSig != null ? activeMacdSig.toFixed(2) : '—'}
              </span>
            )}
            {showVolatility && activeVix != null && (
              <span className="text-violet-600 dark:text-violet-400">
                VolIdx {activeVix.toFixed(1)}%
              </span>
            )}
          </div>
        ) : (
          <div />
        )}

        {/* Interactive Zoom In/Out & Scroll Controls (Time + LH Price Axis) */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">Time:</span>
            <button
              type="button"
              title="Scroll Earlier"
              onClick={() => panTime(Math.max(4, Math.round(clampedVisibleCount * 0.25)))}
              disabled={clampedEndOffset >= maxEndOffset}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              ◀
            </button>
            <button
              type="button"
              title="Zoom In Candles (or Scroll Mouse Wheel Up)"
              onClick={() => zoomTime(0.75)}
              disabled={clampedVisibleCount <= Math.min(MIN_VISIBLE_BARS, totalCandles)}
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Zoom Out Candles"
              onClick={() => zoomTime(1.33)}
              disabled={clampedVisibleCount >= totalCandles}
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Scroll Latest"
              onClick={() => panTime(-Math.max(4, Math.round(clampedVisibleCount * 0.25)))}
              disabled={clampedEndOffset <= 0}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              ▶
            </button>
          </div>

          <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">LH Price:</span>
            <button
              type="button"
              title="Scroll Price Up"
              onClick={() => scrollPrice(1)}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            >
              ▲
            </button>
            <button
              type="button"
              title="Scroll Price Down"
              onClick={() => scrollPrice(-1)}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            >
              ▼
            </button>
            <button
              type="button"
              title="Zoom In Price Scale"
              onClick={() => zoomPrice(1.25)}
              disabled={priceZoom >= 6}
              className="px-1.5 py-0.5 font-mono font-semibold rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              +
            </button>
            <button
              type="button"
              title="Zoom Out Price Scale"
              onClick={() => zoomPrice(0.8)}
              disabled={priceZoom <= 0.25}
              className="px-1.5 py-0.5 font-mono font-semibold rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              -
            </button>
          </div>

          {isModifiedView && (
            <button
              type="button"
              title="Reset Zoom & Auto-Fit"
              onClick={resetView}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-blue-600/10 text-blue-600 dark:text-blue-400 border border-blue-500/30 hover:bg-blue-600/20 font-medium"
            >
              <RotateCcw className="w-3 h-3" />
              Auto
            </button>
          )}

          {!isFullScreen && onOpenFullScreen && (
            <button
              type="button"
              title="Open Chart Full Screen"
              onClick={onOpenFullScreen}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700 font-medium whitespace-nowrap"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Full Screen</span>
            </button>
          )}

          {isFullScreen && onExitFullScreen && (
            <button
              type="button"
              title="Exit Full Screen"
              onClick={onExitFullScreen}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-700 font-medium whitespace-nowrap"
            >
              <Minimize2 className="w-3 h-3" />
              <span>Exit Full Screen</span>
            </button>
          )}
        </div>
      </div>

      {/* SVG Canvas */}
      <div ref={chartContainerRef} className="relative w-full">
        {loading && visibleCandles.length === 0 ? (
          <div className="h-[360px] flex items-center justify-center text-sm text-slate-500">
            Loading historical price series...
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${totalHeight}`}
            className={`w-full h-auto select-none touch-none ${
              !isFullScreen && onOpenFullScreen ? 'cursor-pointer' : 'cursor-crosshair'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              if (dragRef.current.mode === 'NONE') setHoverIdx(null);
            }}
            onDoubleClick={resetView}
          >
            <defs>
              <clipPath id={plotClipId}>
                <rect x={padLeft} y={padTop} width={chartW} height={plotBottom - padTop} />
              </clipPath>
              {rsiY !== -1 && (
                <clipPath id={rsiClipId}>
                  <rect x={padLeft} y={rsiY + 8} width={chartW} height={subPaneHeight - 10} />
                </clipPath>
              )}
              {macdY !== -1 && (
                <clipPath id={macdClipId}>
                  <rect x={padLeft} y={macdY + 8} width={chartW} height={subPaneHeight - 10} />
                </clipPath>
              )}
              {volIdxY !== -1 && (
                <clipPath id={volIdxClipId}>
                  <rect x={padLeft} y={volIdxY + 8} width={chartW} height={subPaneHeight - 10} />
                </clipPath>
              )}
            </defs>

            {/* Left-Hand (LH) Interactive Price Scale Zone */}
            <rect
              x={0}
              y={padTop}
              width={padLeft}
              height={plotBottom - padTop}
              fill="transparent"
              className="cursor-ns-resize"
            />
            <line
              x1={padLeft}
              y1={padTop}
              x2={padLeft}
              y2={subPanesBottom}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
            />

            {/* Horizontal Price Grid + Left-Hand (LH) Side Price Labels */}
            {priceTicks.map((tick, idx) => {
              const y = yForPrice(tick);
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800/80"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    className="fill-slate-500 dark:fill-slate-400 font-mono"
                  >
                    {formatPriceLabel(tick)}
                  </text>
                </g>
              );
            })}

            {/* Clipped Price Plot Area */}
            <g clipPath={`url(#${plotClipId})`}>
              {/* Auto Supply & Demand Zones */}
              {showSupplyDemand &&
                indicators.supplyDemand.map((zone, idx) => {
                  const yTop = yForPrice(zone.high);
                  const yBot = yForPrice(zone.low);
                  const h = Math.max(4, yBot - yTop);
                  const startBarLocal = Math.max(0, zone.startIndex - sliceStart);
                  const xStart =
                    zone.startIndex >= sliceStart && zone.startIndex < sliceEnd
                      ? xForIdx(startBarLocal)
                      : padLeft;
                  const isSupply = zone.type === 'SUPPLY';
                  return (
                    <g key={`sd-${zone.type}-${idx}`}>
                      <rect
                        x={xStart}
                        y={yTop}
                        width={Math.max(12, width - padRight - xStart)}
                        height={h}
                        fill={isSupply ? '#f97316' : '#14b8a6'}
                        fillOpacity="0.12"
                        stroke={isSupply ? '#f97316' : '#14b8a6'}
                        strokeOpacity="0.45"
                        strokeWidth="0.9"
                        strokeDasharray="4 3"
                      />
                      <text
                        x={width - padRight - 6}
                        y={yTop + 10}
                        textAnchor="end"
                        fontSize="8.5"
                        fontWeight="600"
                        fill={isSupply ? '#fb923c' : '#2dd4bf'}
                        className="font-mono"
                      >
                        {isSupply ? 'SUPPLY' : 'DEMAND'} {formatPriceLabel(zone.low)}–
                        {formatPriceLabel(zone.high)}
                      </text>
                    </g>
                  );
                })}

              {/* Inspected Trade Dedicated Supply & Demand Zones */}
              {activeTrade?.demandZone && (
                <g>
                  <rect
                    x={padLeft}
                    y={yForPrice(activeTrade.demandZone.high)}
                    width={chartW}
                    height={Math.max(
                      6,
                      yForPrice(activeTrade.demandZone.low) - yForPrice(activeTrade.demandZone.high)
                    )}
                    fill="#10b981"
                    fillOpacity="0.16"
                    stroke="#10b981"
                    strokeOpacity="0.7"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft + 8}
                    y={yForPrice(activeTrade.demandZone.high) + 11}
                    fontSize="9"
                    fontWeight="700"
                    fill="#10b981"
                    className="font-mono"
                  >
                    TRADE DEMAND ZONE ({formatPriceLabel(activeTrade.demandZone.low)}–
                    {formatPriceLabel(activeTrade.demandZone.high)})
                  </text>
                </g>
              )}
              {activeTrade?.supplyZone && (
                <g>
                  <rect
                    x={padLeft}
                    y={yForPrice(activeTrade.supplyZone.high)}
                    width={chartW}
                    height={Math.max(
                      6,
                      yForPrice(activeTrade.supplyZone.low) - yForPrice(activeTrade.supplyZone.high)
                    )}
                    fill="#f43f5e"
                    fillOpacity="0.14"
                    stroke="#f43f5e"
                    strokeOpacity="0.65"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft + 8}
                    y={yForPrice(activeTrade.supplyZone.high) + 11}
                    fontSize="9"
                    fontWeight="700"
                    fill="#fb7185"
                    className="font-mono"
                  >
                    TRADE SUPPLY ZONE ({formatPriceLabel(activeTrade.supplyZone.low)}–
                    {formatPriceLabel(activeTrade.supplyZone.high)})
                  </text>
                </g>
              )}

              {/* Ichimoku Cloud (Kumo + Tenkan + Kijun) */}
              {showIchimoku && (
                <>
                  {ichimokuCloudPolygons.map((poly, idx) => (
                    <polygon
                      key={`kumo-${idx}`}
                      points={poly.points}
                      fill={poly.bullish ? '#10b981' : '#f43f5e'}
                      fillOpacity="0.14"
                    />
                  ))}
                  <path
                    d={buildLinePath(indicators.ichimoku.senkouA)}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="0.9"
                    strokeOpacity="0.55"
                  />
                  <path
                    d={buildLinePath(indicators.ichimoku.senkouB)}
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="0.9"
                    strokeOpacity="0.55"
                  />
                  <path
                    d={buildLinePath(indicators.ichimoku.tenkan)}
                    fill="none"
                    stroke="#06b6d4"
                    strokeWidth="1.2"
                    strokeOpacity="0.85"
                  />
                  <path
                    d={buildLinePath(indicators.ichimoku.kijun)}
                    fill="none"
                    stroke="#f97316"
                    strokeWidth="1.2"
                    strokeOpacity="0.85"
                  />
                </>
              )}

              {/* Pivots Traditional Auto 15 */}
              {showPivots && indicators.pivots15 && (
                <>
                  {(
                    [
                      ['R3', indicators.pivots15.r3, '#fb7185'],
                      ['R2', indicators.pivots15.r2, '#f97316'],
                      ['R1', indicators.pivots15.r1, '#f59e0b'],
                      ['PP', indicators.pivots15.pp, '#38bdf8'],
                      ['S1', indicators.pivots15.s1, '#34d399'],
                      ['S2', indicators.pivots15.s2, '#14b8a6'],
                      ['S3', indicators.pivots15.s3, '#0d9488'],
                    ] as Array<[string, number, string]>
                  ).map(([lvlName, lvlVal, color]) => {
                    const y = yForPrice(lvlVal);
                    if (y < padTop - 20 || y > plotBottom + 20) return null;
                    return (
                      <g key={`piv-${lvlName}`}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={width - padRight}
                          y2={y}
                          stroke={color}
                          strokeWidth={lvlName === 'PP' ? '1.2' : '0.9'}
                          strokeOpacity="0.7"
                          strokeDasharray={lvlName === 'PP' ? '5 3' : '2 4'}
                        />
                        <text
                          x={width - padRight - 4}
                          y={y - 3}
                          textAnchor="end"
                          fontSize="8.5"
                          fontWeight="600"
                          fill={color}
                          className="font-mono"
                        >
                          {lvlName} {formatPriceLabel(lvlVal)}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}

              {/* Bollinger Bands */}
              {showBB && (
                <>
                  <path
                    d={buildLinePath(indicators.bb.upper)}
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth="1.1"
                    strokeOpacity="0.65"
                  />
                  <path
                    d={buildLinePath(indicators.bb.lower)}
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth="1.1"
                    strokeOpacity="0.65"
                  />
                </>
              )}

              {/* Volume Histogram & Candlesticks */}
              {visibleCandles.map((bar, i) => {
                const x = xForIdx(i);
                const isUp = bar.close >= bar.open;
                const fillCol = isUp ? '#10b981' : '#f43f5e';
                const bodyTop = yForPrice(Math.max(bar.open, bar.close));
                const bodyBot = yForPrice(Math.min(bar.open, bar.close));
                const bodyH = Math.max(1.5, bodyBot - bodyTop);
                const wickTop = yForPrice(bar.high);
                const wickBot = yForPrice(bar.low);
                const volH = (bar.volume / Math.max(maxVol, 1)) * 42;
                const volY = plotBottom - volH;

                return (
                  <g key={`${bar.time}-${i}`}>
                    <rect
                      x={x - candleWidth / 2}
                      y={volY}
                      width={candleWidth}
                      height={volH}
                      fill={fillCol}
                      opacity="0.18"
                    />
                    <line
                      x1={x}
                      y1={wickTop}
                      x2={x}
                      y2={wickBot}
                      stroke={fillCol}
                      strokeWidth="1.2"
                    />
                    <rect
                      x={x - candleWidth / 2}
                      y={bodyTop}
                      width={candleWidth}
                      height={bodyH}
                      fill={fillCol}
                      rx="0.75"
                    />
                  </g>
                );
              })}

              {/* Volume SMA 9 Curve */}
              {showVolSMA && volSmaPath && (
                <path
                  d={volSmaPath}
                  fill="none"
                  stroke="#eab308"
                  strokeWidth="1.4"
                  strokeOpacity="0.9"
                />
              )}

              {/* Supertrend (10, 3) */}
              {showSupertrend &&
                supertrendPaths.map((seg, i) => (
                  <path
                    key={`st-${i}`}
                    d={seg.d}
                    fill="none"
                    stroke={seg.dir === 1 ? '#10b981' : '#f43f5e'}
                    strokeWidth="1.9"
                    strokeOpacity="0.92"
                  />
                ))}

              {/* Moving Averages */}
              {showEMA && (
                <>
                  <path
                    d={buildLinePath(indicators.ema9)}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="1.5"
                  />
                  <path
                    d={buildLinePath(indicators.ema21)}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="1.4"
                  />
                </>
              )}
              {showSMA && (
                <path
                  d={buildLinePath(indicators.sma50)}
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth="1.5"
                />
              )}

              {/* Session-Anchored VWAP Overlay */}
              {showVWAP &&
                vwapPaths.map((d, idx) => (
                  <path
                    key={`vwap-${idx}`}
                    d={d}
                    fill="none"
                    stroke="#ec4899"
                    strokeWidth="2"
                    strokeOpacity="0.95"
                  />
                ))}
              {showVWAP && lastVwapPoint && (
                <text
                  x={width - padRight - 4}
                  y={Math.max(padTop + 11, Math.min(plotBottom - 4, lastVwapPoint.y - 4))}
                  textAnchor="end"
                  fontSize="9"
                  fontWeight="700"
                  fill="#ec4899"
                  className="font-mono"
                >
                  VWAP {formatPriceLabel(lastVwapPoint.val)}
                </text>
              )}

              {/* Execution Markers */}
              {symbolFills.map((fill, idx) => {
                const matchedIdx = fill.timestamp
                  ? findNearestCandleIdx(visibleCandles, fill.timestamp)
                  : null;
                const barIdx =
                  matchedIdx !== null
                    ? matchedIdx
                    : Math.max(2, visibleCandles.length - 3 - idx * 7);
                const bar = visibleCandles[barIdx];
                if (!bar) return null;
                const x = xForIdx(barIdx);
                const y = fill.side === 'BUY' ? yForPrice(bar.low) + 12 : yForPrice(bar.high) - 12;
                return (
                  <g key={`${fill.id}-${idx}`}>
                    <polygon
                      points={
                        fill.side === 'BUY'
                          ? `${x},${y - 6} ${x - 5},${y + 3} ${x + 5},${y + 3}`
                          : `${x},${y + 6} ${x - 5},${y - 3} ${x + 5},${y - 3}`
                      }
                      fill={fill.side === 'BUY' ? '#10b981' : '#f43f5e'}
                    />
                  </g>
                );
              })}

              {/* Inspected Algo Trade Overlay: Entry Price/Time, Exit Price/Time, Stop Loss & SL Hit */}
              {activeTrade && (
                <g>
                  {/* Take Profit Line */}
                  <line
                    x1={padLeft}
                    y1={yForPrice(activeTrade.takeProfitPrice)}
                    x2={width - padRight}
                    y2={yForPrice(activeTrade.takeProfitPrice)}
                    stroke="#10b981"
                    strokeWidth="1.3"
                    strokeDasharray="5 3"
                  />
                  <text
                    x={padLeft + 8}
                    y={yForPrice(activeTrade.takeProfitPrice) - 4}
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#10b981"
                    className="font-mono"
                  >
                    TARGET TP {formatPriceLabel(activeTrade.takeProfitPrice)}
                  </text>

                  {/* Stop Loss Line (+ SL HIT Highlight if hit) */}
                  <line
                    x1={padLeft}
                    y1={yForPrice(activeTrade.stopLossPrice)}
                    x2={width - padRight}
                    y2={yForPrice(activeTrade.stopLossPrice)}
                    stroke="#e11d48"
                    strokeWidth={activeTrade.stopLossHit ? '2.1' : '1.4'}
                    strokeDasharray="5 3"
                  />
                  <text
                    x={padLeft + 8}
                    y={yForPrice(activeTrade.stopLossPrice) + 11}
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#f43f5e"
                    className="font-mono"
                  >
                    {activeTrade.stopLossHit ? '✕ STOP LOSS HIT' : 'STOP LOSS'}{' '}
                    {formatPriceLabel(activeTrade.stopLossPrice)}
                  </text>

                  {/* Entry Price Line */}
                  <line
                    x1={padLeft}
                    y1={yForPrice(activeTrade.entryPrice)}
                    x2={width - padRight}
                    y2={yForPrice(activeTrade.entryPrice)}
                    stroke="#0ea5e9"
                    strokeWidth="1.5"
                    strokeDasharray="6 3"
                  />
                  <text
                    x={padLeft + 8}
                    y={yForPrice(activeTrade.entryPrice) - 4}
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#38bdf8"
                    className="font-mono"
                  >
                    ENTRY {activeTrade.side} {formatPriceLabel(activeTrade.entryPrice)}
                  </text>

                  {/* Vertical Entry Marker */}
                  {inspectedEntryBarIdx !== null && (
                    <g>
                      <line
                        x1={xForIdx(inspectedEntryBarIdx)}
                        y1={padTop}
                        x2={xForIdx(inspectedEntryBarIdx)}
                        y2={plotBottom}
                        stroke="#0ea5e9"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={xForIdx(inspectedEntryBarIdx)}
                        cy={yForPrice(activeTrade.entryPrice)}
                        r="5.5"
                        fill="#0ea5e9"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                      <rect
                        x={Math.min(width - padRight - 108, Math.max(padLeft + 4, xForIdx(inspectedEntryBarIdx) - 52))}
                        y={padTop + 4}
                        width={104}
                        height={16}
                        rx="3"
                        fill="#0284c7"
                      />
                      <text
                        x={Math.min(width - padRight - 56, Math.max(padLeft + 56, xForIdx(inspectedEntryBarIdx)))}
                        y={padTop + 15}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        className="fill-white font-mono"
                      >
                        IN {formatAxisDateTime(visibleCandles[inspectedEntryBarIdx].time, timeframe).top}{' '}
                        {formatPriceLabel(activeTrade.entryPrice)}
                      </text>
                    </g>
                  )}

                  {/* Exit Marker (Closed / SL Hit) OR Live Ongoing Pulse */}
                  {activeTrade.status === 'CLOSED' &&
                    activeTrade.exitPrice !== null &&
                    inspectedExitBarIdx !== null && (
                      <g>
                        <line
                          x1={xForIdx(inspectedExitBarIdx)}
                          y1={padTop}
                          x2={xForIdx(inspectedExitBarIdx)}
                          y2={plotBottom}
                          stroke={activeTrade.stopLossHit ? '#e11d48' : '#10b981'}
                          strokeWidth="1.4"
                          strokeDasharray="3 3"
                        />
                        <circle
                          cx={xForIdx(inspectedExitBarIdx)}
                          cy={yForPrice(activeTrade.exitPrice)}
                          r="6"
                          fill={activeTrade.stopLossHit ? '#e11d48' : '#10b981'}
                          stroke="#ffffff"
                          strokeWidth="1.6"
                        />
                        <rect
                          x={Math.min(width - padRight - 118, Math.max(padLeft + 4, xForIdx(inspectedExitBarIdx) - 58))}
                          y={padTop + 24}
                          width={116}
                          height={16}
                          rx="3"
                          fill={activeTrade.stopLossHit ? '#e11d48' : '#059669'}
                        />
                        <text
                          x={Math.min(width - padRight - 60, Math.max(padLeft + 62, xForIdx(inspectedExitBarIdx)))}
                          y={padTop + 35}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="700"
                          className="fill-white font-mono"
                        >
                          {activeTrade.stopLossHit ? 'SL HIT' : 'EXIT'}{' '}
                          {formatAxisDateTime(visibleCandles[inspectedExitBarIdx].time, timeframe).top}{' '}
                          {formatPriceLabel(activeTrade.exitPrice)}
                        </text>
                      </g>
                    )}

                  {activeTrade.status === 'OPEN' && visibleCandles.length > 0 && (
                    <g>
                      <circle
                        cx={xForIdx(visibleCandles.length - 1)}
                        cy={yForPrice(activeTrade.currentPrice)}
                        r="5.5"
                        fill="#3b82f6"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                    </g>
                  )}
                </g>
              )}

              {/* Current Price Line inside plot */}
              {visibleCandles.length > 0 && (
                <line
                  x1={padLeft}
                  y1={currentPriceY}
                  x2={width - padRight}
                  y2={currentPriceY}
                  stroke={instrument.changePct >= 0 ? '#10b981' : '#f43f5e'}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              )}
            </g>

            {/* Current Price Marker Badge on Left-Hand (LH) Side */}
            {visibleCandles.length > 0 && (
              <g>
                <rect
                  x={4}
                  y={clampedCurrentPriceY - 9}
                  width={padLeft - 8}
                  height={18}
                  rx="4"
                  fill={instrument.changePct >= 0 ? '#059669' : '#e11d48'}
                />
                <text
                  x={padLeft / 2}
                  y={clampedCurrentPriceY + 3.5}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="600"
                  className="fill-white font-mono"
                >
                  {formatPriceLabel(instrument.price)}
                </text>
              </g>
            )}

            {/* RSI 14 Sub-Pane */}
            {rsiY !== -1 && (
              <g>
                <line
                  x1={padLeft}
                  y1={rsiY + 4}
                  x2={width - padRight}
                  y2={rsiY + 4}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                <line
                  x1={padLeft}
                  y1={rsiY + 14 + (30 / 100) * (subPaneHeight - 22)}
                  x2={width - padRight}
                  y2={rsiY + 14 + (30 / 100) * (subPaneHeight - 22)}
                  stroke="#f43f5e"
                  strokeOpacity="0.35"
                  strokeDasharray="3 3"
                />
                <line
                  x1={padLeft}
                  y1={rsiY + 14 + (70 / 100) * (subPaneHeight - 22)}
                  x2={width - padRight}
                  y2={rsiY + 14 + (70 / 100) * (subPaneHeight - 22)}
                  stroke="#10b981"
                  strokeOpacity="0.35"
                  strokeDasharray="3 3"
                />
                <g clipPath={`url(#${rsiClipId})`}>
                  <path
                    d={buildRSIPath(indicators.rsi, rsiY)}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="1.5"
                  />
                </g>
                <text
                  x={padLeft - 8}
                  y={rsiY + 24}
                  textAnchor="end"
                  fontSize="9.5"
                  className="fill-slate-500 dark:fill-slate-400 font-mono"
                >
                  RSI 70
                </text>
                <text
                  x={padLeft - 8}
                  y={rsiY + 56}
                  textAnchor="end"
                  fontSize="9.5"
                  className="fill-slate-500 dark:fill-slate-400 font-mono"
                >
                  RSI 30
                </text>
              </g>
            )}

            {/* MACD (12, 26, 9) Sub-Pane */}
            {macdY !== -1 && (
              <g>
                <line
                  x1={padLeft}
                  y1={macdY + 4}
                  x2={width - padRight}
                  y2={macdY + 4}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                {(() => {
                  const innerTop = macdY + 12;
                  const innerH = subPaneHeight - 18;
                  const zeroY = innerTop + innerH / 2;
                  const yForMacd = (v: number) => zeroY - (v / macdScale) * (innerH / 2);
                  return (
                    <>
                      <line
                        x1={padLeft}
                        y1={zeroY}
                        x2={width - padRight}
                        y2={zeroY}
                        stroke="currentColor"
                        className="text-slate-300 dark:text-slate-700"
                        strokeDasharray="2 3"
                      />
                      <g clipPath={`url(#${macdClipId})`}>
                        {visibleCandles.map((_, i) => {
                          const h = indicators.macd.histogram[i];
                          if (h === null) return null;
                          const x = xForIdx(i);
                          const yh = yForMacd(h);
                          const top = Math.min(zeroY, yh);
                          const barH = Math.max(1, Math.abs(yh - zeroY));
                          return (
                            <rect
                              key={`macd-h-${i}`}
                              x={x - candleWidth / 2}
                              y={top}
                              width={candleWidth}
                              height={barH}
                              fill={h >= 0 ? '#10b981' : '#f43f5e'}
                              opacity="0.45"
                            />
                          );
                        })}
                        <path
                          d={(() => {
                            let d = '';
                            indicators.macd.macd.forEach((v, i) => {
                              if (v === null) return;
                              const x = xForIdx(i);
                              const y = yForMacd(v);
                              d += d === '' ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
                            });
                            return d;
                          })()}
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth="1.4"
                        />
                        <path
                          d={(() => {
                            let d = '';
                            indicators.macd.signal.forEach((v, i) => {
                              if (v === null) return;
                              const x = xForIdx(i);
                              const y = yForMacd(v);
                              d += d === '' ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
                            });
                            return d;
                          })()}
                          fill="none"
                          stroke="#f97316"
                          strokeWidth="1.3"
                        />
                      </g>
                      <text
                        x={padLeft - 8}
                        y={macdY + 22}
                        textAnchor="end"
                        fontSize="9.5"
                        className="fill-sky-500 font-mono"
                      >
                        MACD
                      </text>
                      <text
                        x={padLeft - 8}
                        y={macdY + 54}
                        textAnchor="end"
                        fontSize="9"
                        className="fill-slate-500 dark:fill-slate-400 font-mono"
                      >
                        {typeof activeMacd === 'number' && Number.isFinite(activeMacd)
                          ? activeMacd.toFixed(1)
                          : '0.0'}
                      </text>
                    </>
                  );
                })()}
              </g>
            )}

            {/* Volatility Index (HV 14 Annualized %) Sub-Pane */}
            {volIdxY !== -1 && (
              <g>
                <line
                  x1={padLeft}
                  y1={volIdxY + 4}
                  x2={width - padRight}
                  y2={volIdxY + 4}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                {(() => {
                  const innerTop = volIdxY + 12;
                  const innerH = subPaneHeight - 18;
                  const span = Math.max(volIdxScale.max - volIdxScale.min, 1);
                  const yForVix = (v: number) =>
                    innerTop + ((volIdxScale.max - v) / span) * innerH;
                  let lineD = '';
                  indicators.volatilityIdx.forEach((v, i) => {
                    if (v === null) return;
                    const x = xForIdx(i);
                    const y = yForVix(v);
                    lineD +=
                      lineD === '' ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
                  });
                  return (
                    <>
                      <g clipPath={`url(#${volIdxClipId})`}>
                        {lineD && (
                          <path d={lineD} fill="none" stroke="#a855f7" strokeWidth="1.5" />
                        )}
                      </g>
                      <text
                        x={padLeft - 8}
                        y={volIdxY + 22}
                        textAnchor="end"
                        fontSize="9.5"
                        className="fill-violet-500 font-mono"
                      >
                        VIX%
                      </text>
                      <text
                        x={padLeft - 8}
                        y={volIdxY + 54}
                        textAnchor="end"
                        fontSize="9"
                        className="fill-slate-500 dark:fill-slate-400 font-mono"
                      >
                        {typeof activeVix === 'number' && Number.isFinite(activeVix)
                          ? `${activeVix.toFixed(1)}%`
                          : '—'}
                      </text>
                    </>
                  );
                })()}
              </g>
            )}

            {/* Bottom Date & Time X-Axis Aligned to Candlesticks */}
            <g>
              <line
                x1={padLeft}
                y1={subPanesBottom}
                x2={width - padRight}
                y2={subPanesBottom}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
              />
              <text
                x={padLeft - 8}
                y={subPanesBottom + 14}
                textAnchor="end"
                fontSize="9"
                className="fill-slate-400 dark:fill-slate-500 font-mono"
              >
                IST
              </text>
              {xTimeTicks.map((t) => (
                <g key={t.idx}>
                  <line
                    x1={t.x}
                    y1={padTop}
                    x2={t.x}
                    y2={subPanesBottom}
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800/50"
                    strokeDasharray="2 4"
                  />
                  <line
                    x1={t.x}
                    y1={subPanesBottom}
                    x2={t.x}
                    y2={subPanesBottom + 4}
                    stroke="currentColor"
                    className="text-slate-400 dark:text-slate-600"
                  />
                  <text
                    x={t.x}
                    y={subPanesBottom + 15}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    className="fill-slate-600 dark:fill-slate-300 font-mono"
                  >
                    {t.top}
                  </text>
                  <text
                    x={t.x}
                    y={subPanesBottom + 27}
                    textAnchor="middle"
                    fontSize="9"
                    className="fill-slate-400 dark:fill-slate-500 font-mono"
                  >
                    {t.bottom}
                  </text>
                </g>
              ))}
            </g>

            {/* Interactive Crosshair + LH Price Pill + Bottom Date/Time Pill */}
            {hoverIdx !== null && activeBar && hoverAxisLabel && (
              <g>
                <line
                  x1={xForIdx(hoverIdx)}
                  y1={padTop}
                  x2={xForIdx(hoverIdx)}
                  y2={subPanesBottom}
                  stroke="currentColor"
                  className="text-slate-400 dark:text-slate-500"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                <line
                  x1={padLeft}
                  y1={yForPrice(activeBar.close)}
                  x2={width - padRight}
                  y2={yForPrice(activeBar.close)}
                  stroke="currentColor"
                  className="text-slate-400 dark:text-slate-500"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                {yForPrice(activeBar.close) >= padTop && yForPrice(activeBar.close) <= plotBottom && (
                  <g>
                    <rect
                      x={4}
                      y={yForPrice(activeBar.close) - 9}
                      width={padLeft - 8}
                      height={18}
                      rx="4"
                      fill="#334155"
                    />
                    <text
                      x={padLeft / 2}
                      y={yForPrice(activeBar.close) + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      className="fill-white font-mono"
                    >
                      {formatPriceLabel(activeBar.close)}
                    </text>
                  </g>
                )}
                <g>
                  <rect
                    x={Math.max(padLeft, Math.min(width - padRight - 114, xForIdx(hoverIdx) - 57))}
                    y={subPanesBottom + 3}
                    width={114}
                    height={20}
                    rx="4"
                    fill="#1e293b"
                  />
                  <text
                    x={Math.max(padLeft + 57, Math.min(width - padRight - 57, xForIdx(hoverIdx)))}
                    y={subPanesBottom + 16.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    className="fill-white font-mono"
                  >
                    {hoverAxisLabel.full}
                  </text>
                </g>
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
};
