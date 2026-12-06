import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Zap } from 'lucide-react';
import {
  MarketInstrument,
  MarketSentimentSnapshot,
  OptionPayoffStrategyId,
  SentimentRegime,
} from '../shared/types';

interface BullBearSentimentMeterProps {
  instrument: MarketInstrument;
  spotSymbol?: string;
  onSelectPlaybookStrategy?: (strategyId: OptionPayoffStrategyId, symbol: string) => void;
}

const PCR_RANGES: Array<{
  id: SentimentRegime;
  rangeLabel: string;
  meaning: string;
  textClass: string;
  activeBgClass: string;
}> = [
  {
    id: 'EXTREME_BEARISH',
    rangeLabel: 'PCR < 0.65',
    meaning: 'Extreme Bearish / Oversold Alert',
    textClass: 'text-rose-600 dark:text-rose-400',
    activeBgClass: 'bg-rose-500/12 border-rose-500/35',
  },
  {
    id: 'MODERATELY_BEARISH',
    rangeLabel: '0.65 - 0.85',
    meaning: 'Moderately Bearish (Call Writing)',
    textClass: 'text-orange-600 dark:text-orange-400',
    activeBgClass: 'bg-orange-500/12 border-orange-500/35',
  },
  {
    id: 'NEUTRAL',
    rangeLabel: '0.85 - 1.10',
    meaning: 'Neutral / Rangebound',
    textClass: 'text-amber-600 dark:text-amber-400',
    activeBgClass: 'bg-amber-500/12 border-amber-500/35',
  },
  {
    id: 'MODERATELY_BULLISH',
    rangeLabel: '1.10 - 1.35',
    meaning: 'Moderately Bullish (Put Writing)',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    activeBgClass: 'bg-emerald-500/12 border-emerald-500/35',
  },
  {
    id: 'EXTREME_BULLISH',
    rangeLabel: 'PCR > 1.35',
    meaning: 'Extreme Bullish / Overbought Zone',
    textClass: 'text-teal-600 dark:text-teal-400',
    activeBgClass: 'bg-teal-500/12 border-teal-500/35',
  },
];

const GAUGE_SEGMENTS: Array<{
  from: number;
  to: number;
  color: string;
}> = [
  { from: 0, to: 20, color: '#E11D48' },
  { from: 20, to: 40, color: '#EA580C' },
  { from: 40, to: 60, color: '#EAB308' },
  { from: 60, to: 80, color: '#22C55E' },
  { from: 80, to: 100, color: '#10B981' },
];

function polarToCartesian(cx: number, cy: number, r: number, val0To100: number) {
  const angleDeg = 180 - (val0To100 / 100) * 180;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad),
  };
}

function buildAnnularArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fromVal: number,
  toVal: number
): string {
  const oStart = polarToCartesian(cx, cy, outerR, fromVal);
  const oEnd = polarToCartesian(cx, cy, outerR, toVal);
  const iEnd = polarToCartesian(cx, cy, innerR, toVal);
  const iStart = polarToCartesian(cx, cy, innerR, fromVal);

  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function formatIndianInt(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Math.round(val).toLocaleString('en-IN');
}

function getRegimeColors(regime: SentimentRegime) {
  switch (regime) {
    case 'EXTREME_BULLISH':
      return {
        badge:
          'text-teal-700 dark:text-teal-300 bg-teal-500/12 border-teal-500/40',
        pcrText: 'text-teal-600 dark:text-teal-400',
      };
    case 'MODERATELY_BULLISH':
      return {
        badge:
          'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/40',
        pcrText: 'text-emerald-600 dark:text-emerald-400',
      };
    case 'NEUTRAL':
      return {
        badge:
          'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/40',
        pcrText: 'text-amber-600 dark:text-amber-400',
      };
    case 'MODERATELY_BEARISH':
      return {
        badge:
          'text-orange-700 dark:text-orange-300 bg-orange-500/12 border-orange-500/40',
        pcrText: 'text-orange-600 dark:text-orange-400',
      };
    case 'EXTREME_BEARISH':
      return {
        badge:
          'text-rose-700 dark:text-rose-300 bg-rose-500/12 border-rose-500/40',
        pcrText: 'text-rose-600 dark:text-rose-400',
      };
  }
}

function pcrBandForValue(pcr: number): SentimentRegime {
  if (pcr < 0.65) return 'EXTREME_BEARISH';
  if (pcr < 0.85) return 'MODERATELY_BEARISH';
  if (pcr < 1.1) return 'NEUTRAL';
  if (pcr < 1.35) return 'MODERATELY_BULLISH';
  return 'EXTREME_BULLISH';
}

export const BullBearSentimentMeter: React.FC<BullBearSentimentMeterProps> = ({
  instrument,
  spotSymbol,
  onSelectPlaybookStrategy,
}) => {
  const [snapshot, setSnapshot] = useState<MarketSentimentSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const lastLoadedSymbolRef = useRef<string>('');

  const effectiveUnderlying = spotSymbol || instrument.symbol;
  const priceSignature = `${instrument.symbol}:${effectiveUnderlying}`;

  const fetchSentiment = async (manual = false) => {
    const isSymbolSwitch = lastLoadedSymbolRef.current !== priceSignature;
    if (isSymbolSwitch && !snapshot) setLoading(true);
    if (manual) setRefreshing(true);

    try {
      const qs = new URLSearchParams({
        symbol: instrument.symbol,
        underlying: effectiveUnderlying,
        displayName: instrument.name,
        price: String(instrument.price),
        prevClose: String(instrument.prevClose || instrument.price),
        changePct: String(instrument.changePct ?? 0),
      });
      const res = await fetch(`/api/market/sentiment?${qs.toString()}`);
      if (!res.ok) {
        throw new Error(`Sentiment feed unavailable (${res.status})`);
      }
      const data = (await res.json()) as MarketSentimentSnapshot;
      setSnapshot(data);
      lastLoadedSymbolRef.current = priceSignature;
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live sentiment');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadNow = async () => {
      if (!cancelled) await fetchSentiment(false);
    };
    void loadNow();

    const intervalMs = instrument.marketStatus === 'OPEN' ? 4500 : 15000;
    const timer = window.setInterval(() => {
      if (!cancelled) void fetchSentiment(false);
    }, intervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instrument.symbol, effectiveUnderlying, instrument.marketStatus]);

  const gaugePaths = useMemo(
    () =>
      GAUGE_SEGMENTS.map((seg) => ({
        ...seg,
        d: buildAnnularArcPath(140, 140, 110, 66, seg.from, seg.to),
      })),
    []
  );

  const ticks = useMemo(
    () =>
      [0, 20, 40, 60, 80, 100].map((v) => ({
        val: v,
        inner: polarToCartesian(140, 140, 66, v),
        outerTick: polarToCartesian(140, 140, 61, v),
        labelPos: polarToCartesian(140, 140, 50, v),
      })),
    []
  );

  if (loading && !snapshot) {
    return (
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="h-4 w-52 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          <div className="h-4 w-28 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-5 h-80 bg-slate-100 dark:bg-slate-900/70 rounded-xl animate-pulse" />
          <div className="xl:col-span-7 h-80 bg-slate-100 dark:bg-slate-900/70 rounded-xl animate-pulse" />
        </div>
      </section>
    );
  }

  if (!snapshot) {
    return (
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Bull / Bear Sentiment Meter · {instrument.symbol}
          </h3>
          <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
            {error || 'Sentiment metrics are temporarily unavailable.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchSentiment(true)}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700 whitespace-nowrap"
        >
          Retry Sync
        </button>
      </section>
    );
  }

  const regimeColors = getRegimeColors(snapshot.regime);
  const needleAngleDeg = (snapshot.sentimentScore / 100) * 180 - 90;
  const activePcrBand = pcrBandForValue(snapshot.pcrOI);
  const bearBreadthPct = Math.max(0, 100 - snapshot.bullBreadthPct);

  return (
    <section
      aria-label={`Live Bull Bear Sentiment Meter for ${snapshot.symbol}`}
      className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5"
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* LEFT COLUMN: Gauge + Interpretation + PCR Ranges */}
        <div className="xl:col-span-5 bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Bull / Bear Sentiment Meter
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              <span className="font-mono font-medium">
                {snapshot.symbol}
                {snapshot.baseSymbol !== snapshot.symbol ? ` (${snapshot.baseSymbol})` : ''} Live Data
              </span>
              <button
                type="button"
                onClick={() => void fetchSentiment(true)}
                title="Refresh live sentiment & PCR"
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Semicircular 5-Zone Gauge */}
          <div className="flex flex-col items-center">
            <div className="w-full max-w-[300px]">
              <svg viewBox="0 0 280 156" className="w-full h-auto overflow-visible">
                {/* Colored 5-Band Segments */}
                {gaugePaths.map((seg) => (
                  <path
                    key={seg.from}
                    d={seg.d}
                    fill={seg.color}
                    className="stroke-slate-50 dark:stroke-[#111827]"
                    strokeWidth="2.5"
                  />
                ))}

                {/* Inner Ticks & Labels */}
                {ticks.map((t) => (
                  <g key={t.val}>
                    <line
                      x1={t.inner.x}
                      y1={t.inner.y}
                      x2={t.outerTick.x}
                      y2={t.outerTick.y}
                      className="stroke-slate-400 dark:stroke-slate-500"
                      strokeWidth="1.5"
                    />
                    <text
                      x={t.labelPos.x}
                      y={t.labelPos.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="fill-slate-500 dark:fill-slate-400 font-mono"
                      fontSize="9"
                      fontWeight="600"
                    >
                      {t.val}
                    </text>
                  </g>
                ))}

                {/* Animated Needle */}
                <g
                  style={{
                    transform: `rotate(${needleAngleDeg}deg)`,
                    transformOrigin: '140px 140px',
                    transition: 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  <polygon
                    points="137.2,140 140,42 142.8,140"
                    className="fill-slate-900 dark:fill-white"
                  />
                </g>

                {/* Center Hub Cap */}
                <circle
                  cx="140"
                  cy="140"
                  r="8"
                  className="fill-slate-200 dark:fill-slate-800 stroke-slate-500 dark:stroke-slate-400"
                  strokeWidth="2"
                />
                <circle cx="140" cy="140" r="3.5" className="fill-slate-900 dark:fill-white" />
              </svg>
            </div>

            {/* Score & Bull vs Bear Percentage */}
            <div className="text-center mt-1 w-full max-w-xs">
              <div className="flex items-baseline justify-center gap-1.5 font-mono tabular-nums">
                <span className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {snapshot.sentimentScore.toFixed(1)}
                </span>
                <span className="text-sm text-slate-500 dark:text-slate-400 font-medium">
                  / 100
                </span>
              </div>

              {/* Bull % vs Bear % Split Bar */}
              <div className="mt-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums font-semibold mb-1">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Bull {snapshot.bullPct.toFixed(1)}%
                  </span>
                  <span className="text-rose-600 dark:text-rose-400">
                    Bear {snapshot.bearPct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-[width] duration-300"
                    style={{ width: `${snapshot.bullPct}%` }}
                  />
                  <div
                    className="h-full bg-rose-500 transition-[width] duration-300"
                    style={{ width: `${snapshot.bearPct}%` }}
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-col items-center gap-1.5">
                <span
                  className={`inline-flex items-center px-3 py-1 rounded-full border text-[11px] font-bold tracking-wide uppercase ${regimeColors.badge}`}
                >
                  {snapshot.regimeLabel}
                </span>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Put-Call Ratio (PCR):{' '}
                  <span className={`font-bold ${regimeColors.pcrText}`}>
                    {snapshot.pcrOI.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Market Interpretation */}
          <div className="bg-white dark:bg-[#0B111E] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-white">
              Market Interpretation:{' '}
            </span>
            <span>{snapshot.interpretation}</span>
          </div>

          {/* Standard Indian Market PCR Ranges */}
          <div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
              Standard Indian Market PCR Ranges:
            </div>
            <div className="space-y-1 text-xs font-mono tabular-nums">
              {PCR_RANGES.map((band) => {
                const isActive = band.id === activePcrBand;
                return (
                  <div
                    key={band.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border transition-colors ${
                      isActive
                        ? band.activeBgClass
                        : 'border-transparent bg-white/60 dark:bg-[#0B111E]/60'
                    }`}
                  >
                    <span className={`font-semibold whitespace-nowrap ${band.textClass}`}>
                      {band.rangeLabel}
                    </span>
                    <span
                      className={`text-right truncate ${
                        isActive ? `font-semibold ${band.textClass}` : band.textClass
                      }`}
                    >
                      {band.meaning}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: 2x2 KPI Grid + IV/Skew + Options Playbook */}
        <div className="xl:col-span-7 flex flex-col gap-3.5 justify-between">
          {/* 2x2 PCR & Breadth Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* 1. Market PCR (Open Interest) */}
            <div className="bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Market PCR (Open Interest)
                </span>
                <span className="text-cyan-600 dark:text-cyan-400 font-semibold whitespace-nowrap">
                  Total OI
                </span>
              </div>
              <div className="my-2.5 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {snapshot.pcrOI.toFixed(2)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>Put OI: {formatIndianInt(snapshot.totalPutOI)}</span>
                <span>Call OI: {formatIndianInt(snapshot.totalCallOI)}</span>
              </div>
            </div>

            {/* 2. Intraday Volume PCR */}
            <div className="bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Intraday Volume PCR
                </span>
                <span className="text-blue-600 dark:text-blue-400 font-semibold whitespace-nowrap">
                  Traded Vol
                </span>
              </div>
              <div className="my-2.5 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {snapshot.pcrVolume.toFixed(2)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>Put Vol: {formatIndianInt(snapshot.totalPutVol)}</span>
                <span>Call Vol: {formatIndianInt(snapshot.totalCallVol)}</span>
              </div>
            </div>

            {/* 3. Fresh Additions (Chg OI PCR) */}
            <div className="bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Fresh Additions (Chg OI PCR)
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap">
                  Momentum
                </span>
              </div>
              <div
                className={`my-2.5 text-3xl font-bold font-mono tabular-nums ${
                  snapshot.chgOiPcr >= 1
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : snapshot.chgOiPcr < 0.75
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {snapshot.chgOiPcr.toFixed(2)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>Put Chg: {formatIndianInt(snapshot.totalPutOiChg)}</span>
                <span>Call Chg: {formatIndianInt(snapshot.totalCallOiChg)}</span>
              </div>
            </div>

            {/* 4. Constituent Market Breadth */}
            <div className="bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium truncate">
                  {snapshot.breadthLabel}
                </span>
                <span className="text-amber-600 dark:text-amber-400 font-mono tabular-nums font-semibold whitespace-nowrap">
                  {snapshot.advances} Adv / {snapshot.declines} Dec
                </span>
              </div>
              <div className="my-2.5 flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {snapshot.bullBreadthPct}%
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Bullish Breadth
                </span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-300"
                  style={{ width: `${snapshot.bullBreadthPct}%` }}
                />
                <div
                  className="h-full bg-rose-500 transition-[width] duration-300"
                  style={{ width: `${bearBreadthPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Implied Volatility (IV) & Options Skew */}
          <div className="bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Implied Volatility (IV) &amp; Options Skew
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Volatility Index (India VIX):{' '}
                <strong className="text-slate-900 dark:text-white">
                  {snapshot.indiaVix.toFixed(2)}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-[#0B111E] border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 text-center">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Average Call IV
                </div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {snapshot.avgCallIV.toFixed(2)}%
                </div>
              </div>

              <div className="bg-white dark:bg-[#0B111E] border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 text-center">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Average Put IV
                </div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {snapshot.avgPutIV.toFixed(2)}%
                </div>
              </div>

              <div className="bg-white dark:bg-[#0B111E] border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 text-center">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  IV Skew (Put - Call)
                </div>
                <div
                  className={`mt-1 text-base font-bold font-mono tabular-nums ${
                    snapshot.ivSkew >= 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {snapshot.ivSkew >= 0 ? '+' : ''}
                  {snapshot.ivSkew.toFixed(2)}%
                </div>
              </div>
            </div>
          </div>

          {/* Recommended Options Playbook */}
          <div className="bg-slate-50/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>
                  Recommended Options Playbook for{' '}
                  {snapshot.regimeLabel
                    .toLowerCase()
                    .replace(/\b\w/g, (ch) => ch.toUpperCase())}{' '}
                  Regime
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Click a strategy to open in Backtester
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {snapshot.playbook.map((item) => {
                const isBullish =
                  snapshot.regime === 'EXTREME_BULLISH' ||
                  snapshot.regime === 'MODERATELY_BULLISH';
                const isBearish =
                  snapshot.regime === 'EXTREME_BEARISH' ||
                  snapshot.regime === 'MODERATELY_BEARISH';
                const cardHighlight = isBullish
                  ? 'border-emerald-500/35 hover:border-emerald-500/70 bg-emerald-500/[0.04]'
                  : isBearish
                  ? 'border-rose-500/35 hover:border-rose-500/70 bg-rose-500/[0.04]'
                  : 'border-amber-500/35 hover:border-amber-500/70 bg-amber-500/[0.04]';
                const titleColor = isBullish
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : isBearish
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-amber-700 dark:text-amber-400';

                return (
                  <button
                    key={item.strategyId + item.title}
                    type="button"
                    onClick={() =>
                      onSelectPlaybookStrategy?.(item.strategyId, snapshot.baseSymbol)
                    }
                    className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer bg-white dark:bg-[#0B111E] ${cardHighlight}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold ${titleColor}`}>{item.title}</span>
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.rationale}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
