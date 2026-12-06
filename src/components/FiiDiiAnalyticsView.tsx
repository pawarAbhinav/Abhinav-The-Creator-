import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  BarChart3,
  CircleDot,
  Layers,
  Orbit,
  Pause,
  Play,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  FiiDiiDailyRecord,
  FiiDiiSnapshot,
  InstitutionalDeepSnapshot,
  MarketInstrument,
} from '../shared/types';
import { InstitutionalDeepFlowDesk } from './InstitutionalDeepFlowDesk';

export type FiiDiiAnimationMode = 'PILLARS_3D' | 'ORBITAL_3D' | 'DEPTH_GRAPH_3D' | 'SPHERES_3D';
type HorizonWindow = '1D' | '5D' | '15D' | 'ALL';

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function formatCr(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = signed ? (val > 0 ? '+' : val < 0 ? '-' : '') : val < 0 ? '-' : '';
  return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Cr`;
}

function formatCompactCr(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = signed ? (val > 0 ? '+' : val < 0 ? '-' : '') : val < 0 ? '-' : '';
  return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
    maximumFractionDigits: 0,
  })} Cr`;
}

function flowRegimeLabel(regime: FiiDiiSnapshot['summary']['flowRegime']): string {
  switch (regime) {
    case 'DUAL_ACCUMULATION':
      return 'Dual FII + DII Accumulation';
    case 'DII_ABSORBING_FII_SELLING':
      return 'DII Absorbing FII Outflows';
    case 'FII_LED_RALLY':
      return 'FII-Led Inflow Expansion';
    default:
      return 'Broad Institutional Outflow';
  }
}

interface OverviewFiiDiiStripProps {
  snapshot: FiiDiiSnapshot | null;
  loading: boolean;
  onSync: () => void;
  onOpenFullView: () => void;
}

export const OverviewFiiDiiStrip: React.FC<OverviewFiiDiiStripProps> = ({
  snapshot,
  loading,
  onSync,
  onOpenFullView,
}) => {
  const latest = snapshot?.records?.[0] ?? null;

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Orbit className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Live Institutional FII / DII Cash &amp; F&amp;O Activity
            </h3>
            {latest && (
              <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[10px] font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                {latest.displayDate}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time Foreign (FII/FPI) &amp; Domestic (DII) Gross Buy, Gross Sell, Net Cash, and NSE F&amp;O Index/Stock flows.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSync}
            disabled={loading}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Syncing...' : 'Sync FII/DII'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenFullView}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white whitespace-nowrap"
          >
            Open 3D Flow Studio
          </button>
        </div>
      </div>

      {!latest ? (
        <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
          {loading ? 'Fetching live FII & DII data from web...' : 'Awaiting FII/DII institutional feed.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">FII Cash Net</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                latest.fiiNetCr >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCr(latest.fiiNetCr, true)}
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate">
              Buy {formatCompactCr(latest.fiiGrossBuyCr)} / Sell {formatCompactCr(latest.fiiGrossSellCr)}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">DII Cash Net</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                latest.diiNetCr >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCr(latest.diiNetCr, true)}
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate">
              Buy {formatCompactCr(latest.diiGrossBuyCr)} / Sell {formatCompactCr(latest.diiGrossSellCr)}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Combined Cash</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                latest.combinedNetCr >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCr(latest.combinedNetCr, true)}
            </div>
            <div className="text-[10px] text-slate-400 truncate">Net Institutional Balance</div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">FII Index Futures</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                (latest.fiiIndexFuturesCr ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCr(latest.fiiIndexFuturesCr, true)}
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              Idx Opt: {formatCompactCr(latest.fiiIndexOptionsCr, true)}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">FII Stock F&amp;O</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                (latest.fiiStockFuturesCr ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCr(latest.fiiStockFuturesCr, true)}
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              Stk Opt: {formatCompactCr(latest.fiiStockOptionsCr, true)}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {snapshot?.summary.totalDays ?? 0}D Flow Regime
            </div>
            <div className="text-xs font-semibold text-blue-600 dark:text-blue-400 mt-1 truncate">
              {snapshot ? flowRegimeLabel(snapshot.summary.flowRegime) : '—'}
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate">
              NIFTY {latest.niftyClose ? latest.niftyClose.toLocaleString('en-IN') : '—'} (
              {latest.niftyChangePct !== null
                ? `${latest.niftyChangePct >= 0 ? '+' : ''}${latest.niftyChangePct.toFixed(2)}%`
                : '—'}
              )
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

interface FiiDiiAnalyticsViewProps {
  snapshot: FiiDiiSnapshot | null;
  loading: boolean;
  onSync: () => void;
  deepSnapshot: InstitutionalDeepSnapshot | null;
  deepLoading: boolean;
  instruments: MarketInstrument[];
  onRefreshDeep: () => void;
  onPlotZonesOnChart?: (payload: {
    symbol: string;
    label: string;
    spotPrice: number;
    demandZone: { low: number; high: number };
    supplyZone: { low: number; high: number };
  }) => void;
  onOpenOptionChain?: (symbol: string) => void;
}

const ANIMATION_MODES: Array<{
  id: FiiDiiAnimationMode;
  label: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'PILLARS_3D',
    label: '3D Volume Pillars',
    subtitle: 'Isometric Extruded Buy / Sell / Net Bars',
    Icon: BarChart3,
  },
  {
    id: 'ORBITAL_3D',
    label: '3D Orbital Flow Rings',
    subtitle: 'Round Tilted 3D Concentric Donuts & Particles',
    Icon: Orbit,
  },
  {
    id: 'DEPTH_GRAPH_3D',
    label: '3D Depth Ribbon Graph',
    subtitle: 'Cumulative Institutional Flow + NIFTY Trajectory',
    Icon: Layers,
  },
  {
    id: 'SPHERES_3D',
    label: '3D Volume Spheres',
    subtitle: 'Illuminated Proportional Institutional Bubbles',
    Icon: CircleDot,
  },
];

export const FiiDiiAnalyticsView: React.FC<FiiDiiAnalyticsViewProps> = ({
  snapshot,
  loading,
  onSync,
  deepSnapshot,
  deepLoading,
  instruments,
  onRefreshDeep,
  onPlotZonesOnChart,
  onOpenOptionChain,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isDark = useIsDarkMode();
  const [animMode, setAnimMode] = useState<FiiDiiAnimationMode>('PILLARS_3D');
  const [horizon, setHorizon] = useState<HorizonWindow>('15D');
  const [pillarView, setPillarView] = useState<'NET' | 'VOLUMES'>('VOLUMES');
  const [tiltAngle, setTiltAngle] = useState<'LEFT' | 'CENTER' | 'RIGHT'>('RIGHT');
  const [autoAnimate, setAutoAnimate] = useState(true);
  const [hoveredRecord, setHoveredRecord] = useState<FiiDiiDailyRecord | null>(null);
  const [selectedSphereId, setSelectedSphereId] = useState<string>('FII_BUY');

  const animateEnabled = autoAnimate && !prefersReducedMotion;

  const slicedRecords = useMemo(() => {
    const all = snapshot?.records ?? [];
    if (horizon === '1D') return all.slice(0, 1);
    if (horizon === '5D') return all.slice(0, 5);
    if (horizon === '15D') return all.slice(0, 15);
    return all;
  }, [snapshot, horizon]);

  const chronoRecords = useMemo(() => [...slicedRecords].reverse(), [slicedRecords]);

  const periodTotals = useMemo(() => {
    const sum = (fn: (r: FiiDiiDailyRecord) => number | null) =>
      Number(slicedRecords.reduce((acc, r) => acc + (fn(r) ?? 0), 0).toFixed(2));
    return {
      fiiBuy: sum((r) => r.fiiGrossBuyCr),
      fiiSell: sum((r) => r.fiiGrossSellCr),
      fiiNet: sum((r) => r.fiiNetCr),
      diiBuy: sum((r) => r.diiGrossBuyCr),
      diiSell: sum((r) => r.diiGrossSellCr),
      diiNet: sum((r) => r.diiNetCr),
      combinedNet: sum((r) => r.combinedNetCr),
      idxFut: sum((r) => r.fiiIndexFuturesCr),
      idxOpt: sum((r) => r.fiiIndexOptionsCr),
      stkFut: sum((r) => r.fiiStockFuturesCr),
      stkOpt: sum((r) => r.fiiStockOptionsCr),
    };
  }, [slicedRecords]);

  const latest = snapshot?.records?.[0] ?? null;
  const activeInspect = hoveredRecord ?? latest;

  // Isometric camera offset for 3D Volume Pillars
  const isoDx = tiltAngle === 'LEFT' ? -9 : tiltAngle === 'CENTER' ? 5 : 10;
  const isoDy = tiltAngle === 'CENTER' ? -7 : -9;

  // Compute SVG geometry for 3D Volume Pillars
  const pillarChart = useMemo(() => {
    const bars = chronoRecords.slice(-14);
    const width = 920;
    const height = 340;
    const baseY = pillarView === 'NET' ? 195 : 280;
    const padX = 56;
    const usableW = width - padX * 2;
    const groupW = bars.length > 0 ? usableW / bars.length : usableW;

    let maxAbs = 1000;
    for (const r of bars) {
      if (pillarView === 'NET') {
        maxAbs = Math.max(maxAbs, Math.abs(r.fiiNetCr), Math.abs(r.diiNetCr));
      } else {
        maxAbs = Math.max(
          maxAbs,
          r.fiiGrossBuyCr ?? Math.abs(r.fiiNetCr),
          r.fiiGrossSellCr ?? Math.abs(r.fiiNetCr),
          r.diiGrossBuyCr ?? Math.abs(r.diiNetCr),
          r.diiGrossSellCr ?? Math.abs(r.diiNetCr)
        );
      }
    }

    const scaleH = (val: number) => {
      const ratio = Math.min(1, Math.abs(val) / maxAbs);
      return Math.max(8, ratio * (pillarView === 'NET' ? 130 : 215));
    };

    return { bars, width, height, baseY, padX, groupW, maxAbs, scaleH };
  }, [chronoRecords, pillarView]);

  // Compute cumulative curves for 3D Depth Ribbon Graph
  const depthGraph = useMemo(() => {
    const pts = chronoRecords;
    const width = 920;
    const height = 340;
    const padL = 62;
    const padR = 62;
    const padT = 36;
    const padB = 56;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    let cumFii = 0;
    let cumDii = 0;
    const series = pts.map((r) => {
      cumFii += r.fiiNetCr;
      cumDii += r.diiNetCr;
      return {
        record: r,
        cumFii: Number(cumFii.toFixed(2)),
        cumDii: Number(cumDii.toFixed(2)),
        cumBoth: Number((cumFii + cumDii).toFixed(2)),
      };
    });

    const allVals = series.flatMap((s) => [s.cumFii, s.cumDii, s.cumBoth, 0]);
    const minV = allVals.length ? Math.min(...allVals) : -1000;
    const maxV = allVals.length ? Math.max(...allVals) : 1000;
    const span = Math.max(100, maxV - minV);

    const toX = (idx: number) =>
      series.length <= 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
    const toY = (val: number) => padT + ((maxV - val) / span) * innerH;
    const zeroY = toY(0);

    const makeRibbon = (vals: number[]) => {
      if (vals.length === 0) return { line: '', frontArea: '', depthSide: '' };
      const coords = vals.map((v, idx) => ({ x: toX(idx), y: toY(v) }));
      const line = coords
        .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
        .join(' ');
      const frontArea = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(
        1
      )} L ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`;
      const depthSide =
        coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
        ' ' +
        [...coords]
          .reverse()
          .map((c) => `L ${(c.x + 14).toFixed(1)} ${(c.y - 12).toFixed(1)}`)
          .join(' ') +
        ' Z';
      return { line, frontArea, depthSide, coords };
    };

    const fiiRibbon = makeRibbon(series.map((s) => s.cumFii));
    const diiRibbon = makeRibbon(series.map((s) => s.cumDii));
    const combRibbon = makeRibbon(series.map((s) => s.cumBoth));

    return { width, height, padL, padR, zeroY, series, fiiRibbon, diiRibbon, combRibbon, toX, toY };
  }, [chronoRecords]);

  // 3D Orbital Ring metrics
  const orbitalData = useMemo(() => {
    const fiiTotalVol = Math.max(1, periodTotals.fiiBuy + periodTotals.fiiSell);
    const diiTotalVol = Math.max(1, periodTotals.diiBuy + periodTotals.diiSell);
    const totalCashVol = fiiTotalVol + diiTotalVol;
    const fiiShare = fiiTotalVol / totalCashVol;
    const diiShare = diiTotalVol / totalCashVol;

    const fiiBuyShare = periodTotals.fiiBuy / fiiTotalVol;
    const diiBuyShare = periodTotals.diiBuy / diiTotalVol;

    const fnoSegments = [
      { id: 'IDX_FUT', label: 'Index Futures', val: periodTotals.idxFut, color: '#38bdf8' },
      { id: 'IDX_OPT', label: 'Index Options', val: periodTotals.idxOpt, color: '#a78bfa' },
      { id: 'STK_FUT', label: 'Stock Futures', val: periodTotals.stkFut, color: '#34d399' },
      { id: 'STK_OPT', label: 'Stock Options', val: periodTotals.stkOpt, color: '#fbbf24' },
    ];

    return { fiiShare, diiShare, fiiBuyShare, diiBuyShare, totalCashVol, fnoSegments };
  }, [periodTotals]);

  // 3D Volume Spheres metrics
  const sphereNodes = useMemo(() => {
    const items = [
      {
        id: 'FII_BUY',
        label: 'FII Gross Buy',
        val: periodTotals.fiiBuy,
        grad: 'url(#sphereCyan)',
        accent: '#38bdf8',
        cx: 175,
        cy: 145,
        delay: 0,
      },
      {
        id: 'FII_SELL',
        label: 'FII Gross Sell',
        val: periodTotals.fiiSell,
        grad: 'url(#sphereRose)',
        accent: '#fb7185',
        cx: 335,
        cy: 175,
        delay: 0.25,
      },
      {
        id: 'DII_BUY',
        label: 'DII Gross Buy',
        val: periodTotals.diiBuy,
        grad: 'url(#sphereEmerald)',
        accent: '#34d399',
        cx: 515,
        cy: 135,
        delay: 0.5,
      },
      {
        id: 'DII_SELL',
        label: 'DII Gross Sell',
        val: periodTotals.diiSell,
        grad: 'url(#sphereAmber)',
        accent: '#fbbf24',
        cx: 675,
        cy: 175,
        delay: 0.75,
      },
      {
        id: 'IDX_FUT',
        label: 'FII Idx Futures',
        val: periodTotals.idxFut,
        grad: 'url(#sphereViolet)',
        accent: '#a78bfa',
        cx: 255,
        cy: 265,
        delay: 0.4,
      },
      {
        id: 'IDX_OPT',
        label: 'FII Idx Options',
        val: periodTotals.idxOpt,
        grad: 'url(#sphereIndigo)',
        accent: '#818cf8',
        cx: 430,
        cy: 260,
        delay: 0.65,
      },
      {
        id: 'STK_FUT',
        label: 'FII Stk Futures',
        val: periodTotals.stkFut,
        grad: 'url(#sphereTeal)',
        accent: '#2dd4bf',
        cx: 600,
        cy: 265,
        delay: 0.9,
      },
      {
        id: 'COMB_NET',
        label: 'Combined Cash Net',
        val: periodTotals.combinedNet,
        grad: periodTotals.combinedNet >= 0 ? 'url(#sphereEmerald)' : 'url(#sphereRose)',
        accent: periodTotals.combinedNet >= 0 ? '#34d399' : '#fb7185',
        cx: 790,
        cy: 165,
        delay: 1.1,
      },
    ];
    const maxMag = Math.max(1000, ...items.map((x) => Math.abs(x.val)));
    return items.map((x) => ({
      ...x,
      r: Number((26 + Math.sqrt(Math.abs(x.val) / maxMag) * 44).toFixed(1)),
    }));
  }, [periodTotals]);

  const activeSphere =
    sphereNodes.find((s) => s.id === selectedSphereId) ?? sphereNodes[0];

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Orbit className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                FII / DII Institutional Flow Studio · 3D Interactive Visualizer
              </h2>
              {snapshot?.latestDate && (
                <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[10px] font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                  Latest Session: {snapshot.latestDate}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Click any 3D visualization mode below to morph between extruded volume pillars, rotating round orbital rings, cumulative depth ribbons, and illuminated flow spheres ({snapshot?.sources.join(' + ') || 'Live Institutional Feeds'}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              {(['1D', '5D', '15D', 'ALL'] as HorizonWindow[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setHorizon(w)}
                  className={`px-2.5 py-1.5 rounded-md font-mono font-semibold transition-colors ${
                    horizon === w
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {w === '1D' ? 'Latest' : w === 'ALL' ? `All (${snapshot?.records.length ?? 0}D)` : w}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoAnimate((v) => !v)}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
            >
              {animateEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{animateEnabled ? 'Motion On' : 'Motion Paused'}</span>
            </button>

            <button
              type="button"
              onClick={onSync}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Refreshing...' : 'Refresh Web Data'}</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip for Selected Horizon */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25">
            <div className="text-[11px] text-cyan-700 dark:text-cyan-300">FII Gross Buy</div>
            <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {formatCompactCr(periodTotals.fiiBuy)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Foreign Inflow</div>
          </div>

          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25">
            <div className="text-[11px] text-rose-700 dark:text-rose-300">FII Gross Sell</div>
            <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {formatCompactCr(periodTotals.fiiSell)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Foreign Outflow</div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">FII Net Cash</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                periodTotals.fiiNet >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCompactCr(periodTotals.fiiNet, true)}
            </div>
            <div className="text-[10px] text-slate-400">
              {snapshot?.summary.fiiPositiveDays ?? 0}/{snapshot?.summary.totalDays ?? 0} buy days
            </div>
          </div>

          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">DII Gross Buy</div>
            <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {formatCompactCr(periodTotals.diiBuy)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Domestic Inflow</div>
          </div>

          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
            <div className="text-[11px] text-amber-700 dark:text-amber-300">DII Gross Sell</div>
            <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {formatCompactCr(periodTotals.diiSell)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Domestic Outflow</div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">DII Net Cash</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                periodTotals.diiNet >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCompactCr(periodTotals.diiNet, true)}
            </div>
            <div className="text-[10px] text-slate-400">
              {snapshot?.summary.diiPositiveDays ?? 0}/{snapshot?.summary.totalDays ?? 0} buy days
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">FII Idx Fut / Opt</div>
            <div
              className={`text-xs font-mono tabular-nums font-bold mt-1 ${
                periodTotals.idxFut >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              Fut {formatCompactCr(periodTotals.idxFut, true)}
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate">
              Opt {formatCompactCr(periodTotals.idxOpt, true)}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25">
            <div className="text-[11px] text-indigo-700 dark:text-indigo-300">Combined Cash Net</div>
            <div
              className={`text-sm font-mono tabular-nums font-bold mt-0.5 ${
                periodTotals.combinedNet >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCompactCr(periodTotals.combinedNet, true)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {snapshot ? flowRegimeLabel(snapshot.summary.flowRegime) : '—'}
            </div>
          </div>
        </div>

        {/* Clickable 3D Animation Mode Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          {ANIMATION_MODES.map(({ id, label, subtitle, Icon }) => {
            const active = animMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setAnimMode(id)}
                className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                  active
                    ? 'bg-cyan-50 dark:bg-cyan-600/20 border-cyan-500 text-slate-900 dark:text-white shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-cyan-500/50'
                }`}
              >
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    active
                      ? 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/25 dark:text-cyan-300'
                      : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {label}
                  </div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      active
                        ? 'text-cyan-800/85 dark:text-cyan-200/80'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 3D Animated Stage */}
      <section className="bg-white dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-slate-900 dark:text-slate-100 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Activity className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <span className="font-semibold text-slate-900 dark:text-white">
              {ANIMATION_MODES.find((m) => m.id === animMode)?.label}
            </span>
            {activeInspect && (
              <span className="font-mono text-[11px] text-cyan-700 dark:text-cyan-300">
                · Focus: {activeInspect.displayDate} | FII Net {formatCr(activeInspect.fiiNetCr, true)} | DII Net {formatCr(activeInspect.diiNetCr, true)}
              </span>
            )}
          </div>

          {animMode === 'PILLARS_3D' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
                {(['VOLUMES', 'NET'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPillarView(m)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      pillarView === m
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {m === 'VOLUMES' ? 'Buy / Sell Volumes' : 'Net Flow (+/-)'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
                {(['LEFT', 'CENTER', 'RIGHT'] as const).map((ang) => (
                  <button
                    key={ang}
                    type="button"
                    onClick={() => setTiltAngle(ang)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
                      tiltAngle === ang
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    3D {ang}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* SVG Definitions shared across all 4 3D renderers */}
        {!snapshot || slicedRecords.length === 0 ? (
          <div className="h-[340px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            {loading ? 'Loading live FII/DII data from web...' : 'No institutional flow data available.'}
          </div>
        ) : (
          <>
            {animMode === 'PILLARS_3D' && (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${pillarChart.width} ${pillarChart.height}`}
                  className="w-full min-w-[680px] h-[340px] select-none"
                  role="img"
                  aria-label="3D Isometric FII and DII Volume Pillars"
                >
                  <defs>
                    <linearGradient id="stageFloor" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={isDark ? '#0f172a' : '#f1f5f9'} stopOpacity="0.95" />
                      <stop offset="100%" stopColor={isDark ? '#020617' : '#e2e8f0'} stopOpacity="1" />
                    </linearGradient>
                    <linearGradient id="fiiPosFront" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#22d3ee" />
                      <stop offset="100%" stopColor="#0284c7" />
                    </linearGradient>
                    <linearGradient id="fiiNegFront" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#fb7185" />
                      <stop offset="100%" stopColor="#be123c" />
                    </linearGradient>
                    <linearGradient id="diiPosFront" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#34d399" />
                      <stop offset="100%" stopColor="#047857" />
                    </linearGradient>
                    <linearGradient id="diiNegFront" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#fbbf24" />
                      <stop offset="100%" stopColor="#b45309" />
                    </linearGradient>
                  </defs>

                  {/* 3D Isometric Stage Grid */}
                  <polygon
                    points={`40,${pillarChart.baseY + 26} ${pillarChart.width - 20},${pillarChart.baseY + 26} ${
                      pillarChart.width - 6
                    },${pillarChart.baseY - 12} 60,${pillarChart.baseY - 12}`}
                    fill="url(#stageFloor)"
                    stroke={isDark ? '#1e293b' : '#cbd5e1'}
                    strokeWidth="1"
                  />

                  {[0.25, 0.5, 0.75, 1].map((f) => {
                    const y = pillarChart.baseY - f * (pillarView === 'NET' ? 130 : 215);
                    return (
                      <g key={f}>
                        <line
                          x1={48}
                          y1={y}
                          x2={pillarChart.width - 24}
                          y2={y}
                          stroke={isDark ? '#1e293b' : '#e2e8f0'}
                          strokeDasharray="4 4"
                        />
                        <text
                          x={44}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
                        >
                          {Math.round(f * pillarChart.maxAbs).toLocaleString('en-IN')}
                        </text>
                      </g>
                    );
                  })}

                  <line
                    x1={48}
                    y1={pillarChart.baseY}
                    x2={pillarChart.width - 20}
                    y2={pillarChart.baseY}
                    stroke={isDark ? '#475569' : '#94a3b8'}
                    strokeWidth="1.5"
                  />

                  {pillarChart.bars.map((rec, idx) => {
                    const gx = pillarChart.padX + idx * pillarChart.groupW + pillarChart.groupW * 0.14;
                    const slotW = Math.min(22, Math.max(9, pillarChart.groupW * 0.3));
                    const gap = 5;

                    const items =
                      pillarView === 'VOLUMES'
                        ? [
                            {
                              val: rec.fiiGrossBuyCr ?? Math.max(0, rec.fiiNetCr),
                              front: 'url(#fiiPosFront)',
                              top: '#67e8f9',
                              side: '#0369a1',
                              x: gx,
                            },
                            {
                              val: rec.fiiGrossSellCr ?? Math.abs(Math.min(0, rec.fiiNetCr)),
                              front: 'url(#fiiNegFront)',
                              top: '#fda4af',
                              side: '#9f1239',
                              x: gx + slotW + gap,
                            },
                            {
                              val: rec.diiGrossBuyCr ?? Math.max(0, rec.diiNetCr),
                              front: 'url(#diiPosFront)',
                              top: '#6ee7b7',
                              side: '#065f46',
                              x: gx + (slotW + gap) * 2 + 2,
                            },
                          ]
                        : [
                            {
                              val: rec.fiiNetCr,
                              front: rec.fiiNetCr >= 0 ? 'url(#fiiPosFront)' : 'url(#fiiNegFront)',
                              top: rec.fiiNetCr >= 0 ? '#67e8f9' : '#fda4af',
                              side: rec.fiiNetCr >= 0 ? '#0369a1' : '#9f1239',
                              x: gx,
                            },
                            {
                              val: rec.diiNetCr,
                              front: rec.diiNetCr >= 0 ? 'url(#diiPosFront)' : 'url(#diiNegFront)',
                              top: rec.diiNetCr >= 0 ? '#6ee7b7' : '#fcd34d',
                              side: rec.diiNetCr >= 0 ? '#065f46' : '#92400e',
                              x: gx + slotW + gap + 3,
                            },
                          ];

                    return (
                      <g
                        key={rec.date}
                        onMouseEnter={() => setHoveredRecord(rec)}
                        className="cursor-pointer"
                      >
                        {items.map((bar, bIdx) => {
                          const h = pillarChart.scaleH(bar.val);
                          const isNeg = pillarView === 'NET' && bar.val < 0;
                          const topY = isNeg ? pillarChart.baseY : pillarChart.baseY - h;
                          const botY = isNeg ? pillarChart.baseY + h : pillarChart.baseY;
                          const bw = pillarView === 'VOLUMES' ? Math.max(7, slotW * 0.72) : slotW;

                          const x1 = bar.x;
                          const x2 = bar.x + bw;

                          return (
                            <motion.g
                              key={`${rec.date}-${bIdx}`}
                              initial={animateEnabled ? { opacity: 0, scaleY: 0.1 } : false}
                              animate={{ opacity: 1, scaleY: 1 }}
                              transition={{
                                duration: 0.48,
                                delay: animateEnabled ? idx * 0.035 + bIdx * 0.04 : 0,
                                ease: 'easeOut',
                              }}
                              style={{ transformOrigin: `${x1 + bw / 2}px ${pillarChart.baseY}px` }}
                            >
                              {/* 3D Side Extrusion Face */}
                              <polygon
                                points={
                                  isoDx >= 0
                                    ? `${x2},${topY} ${x2 + isoDx},${topY + isoDy} ${x2 + isoDx},${
                                        botY + isoDy
                                      } ${x2},${botY}`
                                    : `${x1},${topY} ${x1 + isoDx},${topY + isoDy} ${x1 + isoDx},${
                                        botY + isoDy
                                      } ${x1},${botY}`
                                }
                                fill={bar.side}
                                opacity="0.92"
                              />
                              {/* 3D Top Cap Face */}
                              <polygon
                                points={`${x1},${topY} ${x2},${topY} ${x2 + isoDx},${topY + isoDy} ${
                                  x1 + isoDx
                                },${topY + isoDy}`}
                                fill={bar.top}
                              />
                              {/* Front Pillar Face */}
                              <rect
                                x={x1}
                                y={topY}
                                width={bw}
                                height={h}
                                fill={bar.front}
                                rx="1"
                              />
                            </motion.g>
                          );
                        })}

                        <text
                          x={gx + slotW}
                          y={pillarChart.height - 16}
                          textAnchor="middle"
                          className="fill-slate-600 dark:fill-slate-400 text-[9px] font-mono"
                        >
                          {rec.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                  {pillarView === 'VOLUMES' ? (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-cyan-500 dark:bg-cyan-400" /> FII Gross Buy
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 dark:bg-rose-400" /> FII Gross Sell
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 dark:bg-emerald-400" /> DII Gross Buy
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-cyan-500 dark:bg-cyan-400" /> FII Net (+)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 dark:bg-rose-400" /> FII Net (-)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 dark:bg-emerald-400" /> DII Net (+)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 dark:bg-amber-400" /> DII Net (-)
                      </span>
                    </>
                  )}
                </div>
              </div>
            )}

            {animMode === 'ORBITAL_3D' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                <div className="lg:col-span-7 flex justify-center">
                  <svg
                    viewBox="0 0 560 340"
                    className="w-full max-w-[560px] h-[340px] select-none"
                    role="img"
                    aria-label="3D Orbital Round Flow Rings"
                  >
                    <defs>
                      <radialGradient id="coreGlow" cx="50%" cy="45%" r="55%">
                        <stop offset="0%" stopColor={isDark ? '#22d3ee' : '#bae6fd'} stopOpacity={isDark ? '0.45' : '0.65'} />
                        <stop offset="65%" stopColor={isDark ? '#0f172a' : '#f1f5f9'} stopOpacity="0.9" />
                        <stop offset="100%" stopColor={isDark ? '#020617' : '#e2e8f0'} stopOpacity="1" />
                      </radialGradient>
                      <linearGradient id="ringFii" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#22d3ee" />
                        <stop offset="100%" stopColor="#0284c7" />
                      </linearGradient>
                      <linearGradient id="ringDii" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#34d399" />
                        <stop offset="100%" stopColor="#059669" />
                      </linearGradient>
                    </defs>

                    {/* 3D Extruded Outer Ring Base Shadow */}
                    <ellipse
                      cx="280"
                      cy="188"
                      rx="210"
                      ry="112"
                      fill="none"
                      stroke={isDark ? '#0f172a' : '#cbd5e1'}
                      strokeWidth="26"
                    />
                    <ellipse
                      cx="280"
                      cy="176"
                      rx="210"
                      ry="112"
                      fill="url(#coreGlow)"
                      stroke={isDark ? '#1e293b' : '#e2e8f0'}
                      strokeWidth="24"
                    />

                    {/* Outer 3D Tilted Ring: FII vs DII Share */}
                    <g transform="translate(280,174) scale(1, 0.53)">
                      <motion.circle
                        cx="0"
                        cy="0"
                        r="210"
                        fill="none"
                        stroke="url(#ringFii)"
                        strokeWidth="24"
                        strokeDasharray={`${(orbitalData.fiiShare * 1319).toFixed(1)} 1319`}
                        animate={animateEnabled ? { rotate: [0, 360] } : undefined}
                        transition={{ duration: 34, repeat: Infinity, ease: 'linear' }}
                      />
                      <motion.circle
                        cx="0"
                        cy="0"
                        r="210"
                        fill="none"
                        stroke="url(#ringDii)"
                        strokeWidth="24"
                        strokeDasharray={`${(orbitalData.diiShare * 1319).toFixed(1)} 1319`}
                        strokeDashoffset={-(orbitalData.fiiShare * 1319)}
                        animate={animateEnabled ? { rotate: [0, 360] } : undefined}
                        transition={{ duration: 34, repeat: Infinity, ease: 'linear' }}
                      />

                      {/* Middle Ring: FII Buy vs Sell Intensity */}
                      <circle cx="0" cy="0" r="152" fill="none" stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeWidth="18" />
                      <motion.circle
                        cx="0"
                        cy="0"
                        r="152"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="18"
                        strokeDasharray={`${(orbitalData.fiiBuyShare * 955).toFixed(1)} 955`}
                        animate={animateEnabled ? { rotate: [360, 0] } : undefined}
                        transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
                      />
                      <motion.circle
                        cx="0"
                        cy="0"
                        r="152"
                        fill="none"
                        stroke="#fb7185"
                        strokeWidth="18"
                        strokeDasharray={`${((1 - orbitalData.fiiBuyShare) * 955).toFixed(1)} 955`}
                        strokeDashoffset={-(orbitalData.fiiBuyShare * 955)}
                        animate={animateEnabled ? { rotate: [360, 0] } : undefined}
                        transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
                      />

                      {/* Inner Ring: DII Buy vs Sell Intensity */}
                      <circle cx="0" cy="0" r="98" fill="none" stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeWidth="14" />
                      <motion.circle
                        cx="0"
                        cy="0"
                        r="98"
                        fill="none"
                        stroke="#34d399"
                        strokeWidth="14"
                        strokeDasharray={`${(orbitalData.diiBuyShare * 615).toFixed(1)} 615`}
                        animate={animateEnabled ? { rotate: [0, 360] } : undefined}
                        transition={{ duration: 18, repeat: Infinity, ease: 'linear' }}
                      />
                    </g>

                    {/* Floating Center 3D Sphere Core */}
                    <circle
                      cx="280"
                      cy="172"
                      r="44"
                      fill={isDark ? '#0f172a' : '#ffffff'}
                      stroke={periodTotals.combinedNet >= 0 ? '#10b981' : '#f43f5e'}
                      strokeWidth="2.5"
                    />
                    <text
                      x="280"
                      y="165"
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[9px] uppercase tracking-wider"
                    >
                      Combined Net
                    </text>
                    <text
                      x="280"
                      y="182"
                      textAnchor="middle"
                      className={`text-xs font-mono font-bold ${
                        periodTotals.combinedNet >= 0
                          ? 'fill-emerald-600 dark:fill-emerald-400'
                          : 'fill-rose-600 dark:fill-rose-400'
                      }`}
                    >
                      {formatCompactCr(periodTotals.combinedNet, true)}
                    </text>
                  </svg>
                </div>

                {/* Orbital Ring Breakdown Panel */}
                <div className="lg:col-span-5 space-y-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Outer Ring · Institutional Volume Share</span>
                      <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                        {(orbitalData.fiiShare * 100).toFixed(1)}% FII /{' '}
                        {(orbitalData.diiShare * 100).toFixed(1)}% DII
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                      <div
                        className="bg-cyan-500 dark:bg-cyan-400 h-full"
                        style={{ width: `${(orbitalData.fiiShare * 100).toFixed(1)}%` }}
                      />
                      <div
                        className="bg-emerald-500 dark:bg-emerald-400 h-full"
                        style={{ width: `${(orbitalData.diiShare * 100).toFixed(1)}%` }}
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Middle Ring · FII Buy vs Sell Ratio</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        {(orbitalData.fiiBuyShare * 100).toFixed(1)}% Buy
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-rose-500/80 overflow-hidden">
                      <div
                        className="bg-sky-500 dark:bg-sky-400 h-full"
                        style={{ width: `${(orbitalData.fiiBuyShare * 100).toFixed(1)}%` }}
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      FII Derivatives Segments ({horizon === '1D' ? 'Latest' : horizon})
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                      {orbitalData.fnoSegments.map((seg) => (
                        <div key={seg.id} className="p-2 rounded-lg bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">{seg.label}</div>
                          <div
                            className={`text-xs font-bold mt-0.5 ${
                              seg.val >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatCompactCr(seg.val, true)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {animMode === 'DEPTH_GRAPH_3D' && (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${depthGraph.width} ${depthGraph.height}`}
                  className="w-full min-w-[680px] h-[340px] select-none"
                  role="img"
                  aria-label="3D Depth Cumulative FII and DII Flow Graph"
                >
                  <defs>
                    <linearGradient id="fiiDepthFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={isDark ? '#22d3ee' : '#0284c7'} stopOpacity={isDark ? '0.45' : '0.26'} />
                      <stop offset="100%" stopColor="#0284c7" stopOpacity="0.04" />
                    </linearGradient>
                    <linearGradient id="diiDepthFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={isDark ? '#34d399' : '#059669'} stopOpacity={isDark ? '0.45' : '0.26'} />
                      <stop offset="100%" stopColor="#059669" stopOpacity="0.04" />
                    </linearGradient>
                  </defs>

                  <line
                    x1={depthGraph.padL}
                    y1={depthGraph.zeroY}
                    x2={depthGraph.width - depthGraph.padR}
                    y2={depthGraph.zeroY}
                    stroke={isDark ? '#475569' : '#94a3b8'}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={depthGraph.padL - 8}
                    y={depthGraph.zeroY + 3}
                    textAnchor="end"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                  >
                    ₹0 Cr
                  </text>

                  {/* 3D Extruded Back Depth Ribbons */}
                  {depthGraph.diiRibbon.depthSide && (
                    <path d={depthGraph.diiRibbon.depthSide} fill={isDark ? '#065f46' : '#a7f3d0'} opacity={isDark ? '0.55' : '0.65'} />
                  )}
                  {depthGraph.fiiRibbon.depthSide && (
                    <path d={depthGraph.fiiRibbon.depthSide} fill={isDark ? '#0369a1' : '#bae6fd'} opacity={isDark ? '0.55' : '0.65'} />
                  )}

                  {/* Front Translucent Area Planes */}
                  {depthGraph.diiRibbon.frontArea && (
                    <path d={depthGraph.diiRibbon.frontArea} fill="url(#diiDepthFill)" />
                  )}
                  {depthGraph.fiiRibbon.frontArea && (
                    <path d={depthGraph.fiiRibbon.frontArea} fill="url(#fiiDepthFill)" />
                  )}

                  {/* Animated Crest Lines */}
                  {depthGraph.diiRibbon.line && (
                    <motion.path
                      d={depthGraph.diiRibbon.line}
                      fill="none"
                      stroke={isDark ? '#34d399' : '#059669'}
                      strokeWidth="3"
                      initial={animateEnabled ? { pathLength: 0 } : false}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.9, ease: 'easeOut' }}
                    />
                  )}
                  {depthGraph.fiiRibbon.line && (
                    <motion.path
                      d={depthGraph.fiiRibbon.line}
                      fill="none"
                      stroke={isDark ? '#22d3ee' : '#0891b2'}
                      strokeWidth="3"
                      initial={animateEnabled ? { pathLength: 0 } : false}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.9, ease: 'easeOut', delay: 0.1 }}
                    />
                  )}
                  {depthGraph.combRibbon.line && (
                    <motion.path
                      d={depthGraph.combRibbon.line}
                      fill="none"
                      stroke={isDark ? '#fbbf24' : '#d97706'}
                      strokeWidth="2"
                      strokeDasharray="6 4"
                      initial={animateEnabled ? { pathLength: 0 } : false}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.9, ease: 'easeOut', delay: 0.2 }}
                    />
                  )}

                  {/* Interactive Hover Points */}
                  {depthGraph.series.map((pt, idx) => {
                    const x = depthGraph.toX(idx);
                    const yFii = depthGraph.toY(pt.cumFii);
                    const yDii = depthGraph.toY(pt.cumDii);
                    return (
                      <g
                        key={pt.record.date}
                        onMouseEnter={() => setHoveredRecord(pt.record)}
                        className="cursor-pointer"
                      >
                        <circle cx={x} cy={yFii} r="4" fill={isDark ? '#22d3ee' : '#0891b2'} />
                        <circle cx={x} cy={yDii} r="4" fill={isDark ? '#34d399' : '#059669'} />
                        {(idx === 0 ||
                          idx === depthGraph.series.length - 1 ||
                          idx % Math.max(1, Math.floor(depthGraph.series.length / 6)) === 0) && (
                          <text
                            x={x}
                            y={depthGraph.height - 16}
                            textAnchor="middle"
                            className="fill-slate-600 dark:fill-slate-400 text-[9px] font-mono"
                          >
                            {pt.record.date.slice(5)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>

                <div className="flex flex-wrap items-center justify-center gap-5 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-cyan-600 dark:bg-cyan-400" /> Cumulative FII Cash Flow
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400" /> Cumulative DII Cash Flow
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-amber-600 dark:bg-amber-400" /> Combined Net Balance
                  </span>
                </div>
              </div>
            )}

            {animMode === 'SPHERES_3D' && (
              <div className="space-y-2">
                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox="0 0 920 340"
                    className="w-full min-w-[680px] h-[340px] select-none"
                    role="img"
                    aria-label="3D Illuminated Volume Spheres"
                  >
                    <defs>
                      <radialGradient id="sphereCyan" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#cffafe" />
                        <stop offset="40%" stopColor="#22d3ee" />
                        <stop offset="100%" stopColor="#0e7490" />
                      </radialGradient>
                      <radialGradient id="sphereRose" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#ffe4e6" />
                        <stop offset="40%" stopColor="#fb7185" />
                        <stop offset="100%" stopColor="#9f1239" />
                      </radialGradient>
                      <radialGradient id="sphereEmerald" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#d1fae5" />
                        <stop offset="40%" stopColor="#34d399" />
                        <stop offset="100%" stopColor="#065f46" />
                      </radialGradient>
                      <radialGradient id="sphereAmber" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#fef3c7" />
                        <stop offset="40%" stopColor="#fbbf24" />
                        <stop offset="100%" stopColor="#92400e" />
                      </radialGradient>
                      <radialGradient id="sphereViolet" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#ede9fe" />
                        <stop offset="40%" stopColor="#a78bfa" />
                        <stop offset="100%" stopColor="#5b21b6" />
                      </radialGradient>
                      <radialGradient id="sphereIndigo" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#e0e7ff" />
                        <stop offset="40%" stopColor="#818cf8" />
                        <stop offset="100%" stopColor="#3730a3" />
                      </radialGradient>
                      <radialGradient id="sphereTeal" cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#ccfbf1" />
                        <stop offset="40%" stopColor="#2dd4bf" />
                        <stop offset="100%" stopColor="#115e59" />
                      </radialGradient>
                    </defs>

                    {sphereNodes.map((node) => {
                      const isSel = node.id === activeSphere.id;
                      return (
                        <motion.g
                          key={node.id}
                          onClick={() => setSelectedSphereId(node.id)}
                          className="cursor-pointer"
                          animate={
                            animateEnabled
                              ? { y: [0, -7, 0] }
                              : undefined
                          }
                          transition={{
                            duration: 3.4,
                            repeat: Infinity,
                            ease: 'easeInOut',
                            delay: node.delay,
                          }}
                        >
                          {/* Ground 3D Floor Shadow */}
                          <ellipse
                            cx={node.cx}
                            cy={node.cy + node.r + 14}
                            rx={node.r * 0.72}
                            ry={6}
                            fill={isDark ? '#020617' : '#94a3b8'}
                            opacity={isDark ? '0.7' : '0.35'}
                          />
                          {isSel && (
                            <circle
                              cx={node.cx}
                              cy={node.cy}
                              r={node.r + 6}
                              fill="none"
                              stroke={node.accent}
                              strokeWidth="2"
                              strokeDasharray="4 4"
                            />
                          )}
                          <circle cx={node.cx} cy={node.cy} r={node.r} fill={node.grad} />
                          {/* Specular Light Highlight */}
                          <ellipse
                            cx={node.cx - node.r * 0.28}
                            cy={node.cy - node.r * 0.28}
                            rx={node.r * 0.26}
                            ry={node.r * 0.14}
                            fill="#ffffff"
                            opacity="0.48"
                            transform={`rotate(-28 ${node.cx - node.r * 0.28} ${
                              node.cy - node.r * 0.28
                            })`}
                          />
                          <text
                            x={node.cx}
                            y={node.cy - 2}
                            textAnchor="middle"
                            className="fill-slate-950 text-[10px] font-bold pointer-events-none"
                          >
                            {node.label.replace('FII ', '').replace('DII ', '')}
                          </text>
                          <text
                            x={node.cx}
                            y={node.cy + 12}
                            textAnchor="middle"
                            className="fill-slate-950 text-[10px] font-mono font-bold pointer-events-none"
                          >
                            {formatCompactCr(node.val, node.id.includes('NET') || node.id.includes('IDX') || node.id.includes('STK'))}
                          </text>
                        </motion.g>
                      );
                    })}
                  </svg>
                </div>
                <div className="text-center text-xs font-mono text-cyan-700 dark:text-cyan-300">
                  Selected Sphere: {activeSphere.label} — {formatCr(activeSphere.val, true)}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Complete Daily Institutional Ledger Table */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Daily FII / DII Cash &amp; Derivatives Activity Ledger ({slicedRecords.length} Sessions)
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Hover any row to sync focus · Figures in ₹ Crores
          </span>
        </div>

        <div className="overflow-x-auto max-h-[520px]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-left font-medium">Session Date</th>
                <th className="py-2.5 px-3 text-right font-medium">FII Gross Buy</th>
                <th className="py-2.5 px-3 text-right font-medium">FII Gross Sell</th>
                <th className="py-2.5 px-3 text-right font-medium">FII Net Cash</th>
                <th className="py-2.5 px-3 text-right font-medium">DII Gross Buy</th>
                <th className="py-2.5 px-3 text-right font-medium">DII Gross Sell</th>
                <th className="py-2.5 px-3 text-right font-medium">DII Net Cash</th>
                <th className="py-2.5 px-3 text-right font-medium">Combined Net</th>
                <th className="py-2.5 px-3 text-right font-medium">FII Idx Fut / Opt</th>
                <th className="py-2.5 px-3 text-right font-medium">NIFTY 50</th>
                <th className="py-2.5 px-3 text-right font-medium">SENSEX</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {slicedRecords.map((rec) => (
                <tr
                  key={rec.date}
                  onMouseEnter={() => setHoveredRecord(rec)}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <td className="py-2.5 px-3 font-sans font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {rec.displayDate}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatCr(rec.fiiGrossBuyCr)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatCr(rec.fiiGrossSellCr)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                      rec.fiiNetCr >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatCr(rec.fiiNetCr, true)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatCr(rec.diiGrossBuyCr)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatCr(rec.diiGrossSellCr)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                      rec.diiNetCr >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatCr(rec.diiNetCr, true)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                      rec.combinedNetCr >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatCr(rec.combinedNetCr, true)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[11px] whitespace-nowrap">
                    <div
                      className={
                        (rec.fiiIndexFuturesCr ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      Fut {formatCompactCr(rec.fiiIndexFuturesCr, true)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Opt {formatCompactCr(rec.fiiIndexOptionsCr, true)}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {rec.niftyClose ? (
                      <div>
                        <div className="text-slate-900 dark:text-white">
                          {rec.niftyClose.toLocaleString('en-IN')}
                        </div>
                        {rec.niftyChangePct !== null && (
                          <div
                            className={`text-[10px] inline-flex items-center gap-0.5 ${
                              rec.niftyChangePct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {rec.niftyChangePct >= 0 ? (
                              <TrendingUp className="w-3 h-3" />
                            ) : (
                              <TrendingDown className="w-3 h-3" />
                            )}
                            {rec.niftyChangePct >= 0 ? '+' : ''}
                            {rec.niftyChangePct.toFixed(2)}%
                          </div>
                        )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {rec.sensexClose ? (
                      <div>
                        <div className="text-slate-900 dark:text-white">
                          {rec.sensexClose.toLocaleString('en-IN')}
                        </div>
                        {rec.sensexChangePct !== null && (
                          <div
                            className={`text-[10px] ${
                              rec.sensexChangePct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {rec.sensexChangePct >= 0 ? '+' : ''}
                            {rec.sensexChangePct.toFixed(2)}%
                          </div>
                        )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <InstitutionalDeepFlowDesk
        deepSnapshot={deepSnapshot}
        loading={deepLoading}
        instruments={instruments}
        onRefresh={onRefreshDeep}
        onPlotZonesOnChart={onPlotZonesOnChart}
        onOpenOptionChain={onOpenOptionChain}
      />
    </div>
  );
};
