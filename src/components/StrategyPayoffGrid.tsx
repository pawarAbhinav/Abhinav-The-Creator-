import React, { useMemo, useState } from 'react';
import {
  analyzeStrategyPayoff,
  buildThumbnailPayoffPoints,
  OPTION_PAYOFF_CATEGORIES,
  OPTION_PAYOFF_STRATEGIES,
  type OptionPayoffStrategyDef,
  type ResolvedStrategyLeg,
} from '../shared/optionStrategies';
import { formatNativePrice } from '../shared/quantEngine';
import type { CurrencyCode, OptionPayoffCategory, OptionPayoffStrategyId } from '../shared/types';

function splitZeroCrossingSegments(
  pts: Array<{ sx: number; sy: number; val: number }>
): { greenPaths: string[]; redPaths: string[] } {
  const greenPaths: string[] = [];
  const redPaths: string[] = [];
  if (pts.length < 2) return { greenPaths, redPaths };

  let curSide: 'G' | 'R' | null = null;
  let curSeg: Array<{ sx: number; sy: number }> = [];

  const flush = () => {
    if (curSeg.length >= 2 && curSide) {
      const d = curSeg
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`)
        .join(' ');
      if (curSide === 'G') greenPaths.push(d);
      else redPaths.push(d);
    }
    curSeg = [];
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const aPos = a.val >= 0;
    const bPos = b.val >= 0;

    if (aPos === bPos) {
      const side: 'G' | 'R' = aPos ? 'G' : 'R';
      if (curSide !== side) {
        flush();
        curSide = side;
        curSeg.push({ sx: a.sx, sy: a.sy });
      } else if (curSeg.length === 0) {
        curSeg.push({ sx: a.sx, sy: a.sy });
      }
      curSeg.push({ sx: b.sx, sy: b.sy });
    } else {
      const denom = b.val - a.val;
      const t = Math.abs(denom) > 1e-9 ? (0 - a.val) / denom : 0.5;
      const cx = a.sx + t * (b.sx - a.sx);
      const cy = a.sy + t * (b.sy - a.sy);

      const firstSide: 'G' | 'R' = aPos ? 'G' : 'R';
      if (curSide !== firstSide) {
        flush();
        curSide = firstSide;
        curSeg.push({ sx: a.sx, sy: a.sy });
      } else if (curSeg.length === 0) {
        curSeg.push({ sx: a.sx, sy: a.sy });
      }
      curSeg.push({ sx: cx, sy: cy });
      flush();

      curSide = bPos ? 'G' : 'R';
      curSeg = [
        { sx: cx, sy: cy },
        { sx: b.sx, sy: b.sy },
      ];
    }
  }
  flush();
  return { greenPaths, redPaths };
}

export const StrategyPayoffThumbnail: React.FC<{
  strategy: OptionPayoffStrategyDef;
  className?: string;
}> = ({ strategy, className = 'w-14 h-10' }) => {
  const { greenPaths, redPaths, zeroY } = useMemo(() => {
    const raw = buildThumbnailPayoffPoints(strategy);
    const minX = raw[0]?.x ?? 84;
    const maxX = raw[raw.length - 1]?.x ?? 116;
    const ys = raw.map((p) => p.y);
    const maxPos = Math.max(0.4, ...ys);
    const maxNeg = Math.max(0.4, ...ys.map((y) => -y));

    // Place zero line cleanly proportional to positive/negative balance, clamped inside view
    const topPad = 6;
    const botPad = 34;
    const usableH = botPad - topPad;
    const rawZeroRatio = maxPos / (maxPos + maxNeg);
    const clampedRatio = Math.min(0.72, Math.max(0.28, rawZeroRatio));
    const zY = topPad + clampedRatio * usableH;

    // Scale positive and negative sides smoothly while respecting true curve geometry
    const posScale = (zY - topPad) / maxPos;
    const negScale = (botPad - zY) / maxNeg;
    const sharedScale = Math.min(posScale, negScale);
    // Boost small flat credit/debit plateaus slightly if wing is ultra-steep so plateau remains clearly readable
    const posAdj = maxPos < maxNeg * 0.28 ? posScale * 0.55 : sharedScale;
    const negAdj = maxNeg < maxPos * 0.28 ? negScale * 0.55 : sharedScale;

    const leftX = 9;
    const rightX = 51;
    const mapped = raw.map((p) => {
      const sx = leftX + ((p.x - minX) / Math.max(1e-6, maxX - minX)) * (rightX - leftX);
      const sy = p.y >= 0 ? zY - p.y * posAdj : zY - p.y * negAdj;
      return {
        sx,
        sy: Math.min(36, Math.max(4, sy)),
        val: p.y,
      };
    });

    return {
      ...splitZeroCrossingSegments(mapped),
      zeroY: zY,
    };
  }, [strategy]);

  return (
    <svg
      viewBox="0 0 56 40"
      className={className}
      aria-hidden="true"
    >
      {/* Left Y-Axis */}
      <line
        x1={7}
        y1={4}
        x2={7}
        y2={36}
        stroke="currentColor"
        className="text-slate-300 dark:text-slate-700"
        strokeWidth={1}
      />
      {/* Dashed Breakeven Zero Line */}
      <line
        x1={7}
        y1={zeroY}
        x2={52}
        y2={zeroY}
        stroke="currentColor"
        className="text-slate-300 dark:text-slate-600"
        strokeWidth={1}
        strokeDasharray="3 3"
      />
      {redPaths.map((d, idx) => (
        <path
          key={`r-${idx}`}
          d={d}
          fill="none"
          stroke="#dc2626"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {greenPaths.map((d, idx) => (
        <path
          key={`g-${idx}`}
          d={d}
          fill="none"
          stroke="#16a34a"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
};

interface StrategyPayoffGalleryProps {
  selectedStrategyId: OptionPayoffStrategyId | null;
  onSelectStrategy: (strategy: OptionPayoffStrategyDef) => void;
  compact?: boolean;
}

export const StrategyPayoffGallery: React.FC<StrategyPayoffGalleryProps> = ({
  selectedStrategyId,
  onSelectStrategy,
  compact = false,
}) => {
  const [activeCat, setActiveCat] = useState<'ALL' | OptionPayoffCategory>('ALL');

  const groups = useMemo(() => {
    const cats =
      activeCat === 'ALL'
        ? OPTION_PAYOFF_CATEGORIES
        : OPTION_PAYOFF_CATEGORIES.filter((c) => c.id === activeCat);
    return cats.map((cat) => ({
      ...cat,
      items: OPTION_PAYOFF_STRATEGIES.filter((s) => s.category === cat.id),
    }));
  }, [activeCat]);

  return (
    <div className="space-y-3">
      {/* Category Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveCat('ALL')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
              activeCat === 'ALL'
                ? 'bg-slate-900 dark:bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            All ({OPTION_PAYOFF_STRATEGIES.length})
          </button>
          {OPTION_PAYOFF_CATEGORIES.map((cat) => {
            const count = OPTION_PAYOFF_STRATEGIES.filter((s) => s.category === cat.id).length;
            const active = activeCat === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCat(cat.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? cat.id === 'BULLISH'
                      ? 'bg-emerald-600 text-white'
                      : cat.id === 'BEARISH'
                      ? 'bg-rose-600 text-white'
                      : cat.id === 'NEUTRAL'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-800 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Click any strategy card to load live legs &amp; payoff diagram
        </span>
      </div>

      {/* Category Sections */}
      <div className="space-y-4">
        {groups.map((grp) => (
          <div key={grp.id} className="space-y-2">
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                  grp.id === 'BULLISH'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : grp.id === 'BEARISH'
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : grp.id === 'NEUTRAL'
                    ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {grp.label} ({grp.items.length})
              </span>
            </div>

            <div
              className={`grid gap-2.5 ${
                compact
                  ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5'
                  : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5'
              }`}
            >
              {grp.items.map((strat) => {
                const isSelected = selectedStrategyId === strat.id;
                return (
                  <button
                    key={strat.id}
                    type="button"
                    onClick={() => onSelectStrategy(strat)}
                    title={strat.shortDesc}
                    className={`group rounded-xl border p-2.5 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35 ring-1 ring-blue-500 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/80 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <StrategyPayoffThumbnail
                      strategy={strat}
                      className="w-16 h-11 mb-1.5"
                    />
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-tight">
                      {strat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface InteractivePayoffDiagramProps {
  legs: ResolvedStrategyLeg[];
  spotPrice: number;
  strikeStep: number;
  lotSize: number;
  lots: number;
  ivPct: number;
  nativeCurrency: CurrencyCode;
}

export const InteractivePayoffDiagram: React.FC<InteractivePayoffDiagramProps> = ({
  legs,
  spotPrice,
  strikeStep,
  lotSize,
  lots,
  ivPct,
  nativeCurrency,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const multiplier = Math.max(1, lotSize) * Math.max(1, lots);
  const summary = useMemo(
    () =>
      analyzeStrategyPayoff(
        legs,
        spotPrice,
        strikeStep,
        multiplier,
        Math.max(0.08, ivPct / 100)
      ),
    [legs, spotPrice, strikeStep, multiplier, ivPct]
  );

  if (summary.points.length < 2) return null;

  const width = 680;
  const height = 210;
  const padL = 64;
  const padR = 18;
  const padT = 16;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const minSpot = summary.points[0].spot;
  const maxSpot = summary.points[summary.points.length - 1].spot;
  const pnls = summary.points.map((p) => p.pnl);
  const minPnl = Math.min(0, ...pnls);
  const maxPnl = Math.max(0, ...pnls);
  const pnlRange = Math.max(1, maxPnl - minPnl);

  const toX = (s: number) =>
    padL + ((s - minSpot) / Math.max(1e-6, maxSpot - minSpot)) * innerW;
  const toY = (pnl: number) =>
    padT + ((maxPnl - pnl) / pnlRange) * innerH;

  const zeroY = toY(0);
  const spotX = Math.min(padL + innerW, Math.max(padL, toX(spotPrice)));

  const mapped = summary.points.map((p) => ({
    sx: toX(p.spot),
    sy: toY(p.pnl),
    val: p.pnl,
  }));
  const { greenPaths, redPaths } = splitZeroCrossingSegments(mapped);

  const hoverPt =
    hoverIdx !== null && summary.points[hoverIdx] ? summary.points[hoverIdx] : null;

  const formatPnlCompact = (val: number) => {
    const sign = val >= 0 ? '+' : '-';
    return `${sign}${formatNativePrice(Math.abs(val), nativeCurrency)}`;
  };

  return (
    <div className="space-y-2.5">
      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Max Profit</div>
          <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
            {summary.maxProfit === 'UNLIMITED'
              ? 'Unlimited'
              : formatPnlCompact(summary.maxProfit)}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Max Loss</div>
          <div className="font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5">
            {summary.maxLoss === 'UNLIMITED'
              ? 'Unlimited'
              : formatPnlCompact(summary.maxLoss)}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {summary.netPremium >= 0 ? 'Net Credit' : 'Net Debit'}
          </div>
          <div
            className={`font-mono font-bold mt-0.5 ${
              summary.netPremium >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {formatNativePrice(Math.abs(summary.netPremium), nativeCurrency)}
          </div>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-3 py-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Breakeven(s)</div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
            {summary.breakevens.length > 0
              ? summary.breakevens.map((b) => b.toLocaleString('en-IN')).join(' / ')
              : '—'}
          </div>
        </div>
      </div>

      {/* Payoff SVG */}
      <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-48 select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const frac = Math.min(1, Math.max(0, (relX - padL) / innerW));
            setHoverIdx(Math.round(frac * (summary.points.length - 1)));
          }}
        >
          {/* Dashed Zero Line */}
          <line
            x1={padL}
            y1={zeroY}
            x2={padL + innerW}
            y2={zeroY}
            stroke="currentColor"
            className="text-slate-300 dark:text-slate-700"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
          <text
            x={padL - 6}
            y={zeroY + 3}
            textAnchor="end"
            className="fill-slate-400 text-[9px] font-mono"
          >
            0
          </text>
          <text
            x={padL - 6}
            y={padT + 8}
            textAnchor="end"
            className="fill-emerald-600 dark:fill-emerald-400 text-[9px] font-mono"
          >
            +{Math.round(maxPnl).toLocaleString('en-IN')}
          </text>
          <text
            x={padL - 6}
            y={padT + innerH}
            textAnchor="end"
            className="fill-rose-600 dark:fill-rose-400 text-[9px] font-mono"
          >
            {Math.round(minPnl).toLocaleString('en-IN')}
          </text>

          {/* Current Spot Line */}
          <line
            x1={spotX}
            y1={padT}
            x2={spotX}
            y2={padT + innerH}
            stroke="#3b82f6"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          <text
            x={spotX}
            y={height - 6}
            textAnchor="middle"
            className="fill-blue-600 dark:fill-blue-400 text-[9px] font-mono font-semibold"
          >
            Spot {spotPrice.toLocaleString('en-IN')}
          </text>

          {/* Red & Green Segments */}
          {redPaths.map((d, idx) => (
            <path
              key={`pr-${idx}`}
              d={d}
              fill="none"
              stroke="#dc2626"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {greenPaths.map((d, idx) => (
            <path
              key={`pg-${idx}`}
              d={d}
              fill="none"
              stroke="#16a34a"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Breakeven Dots */}
          {summary.breakevens.map((be, i) => (
            <circle
              key={`be-${i}`}
              cx={toX(be)}
              cy={zeroY}
              r={3.5}
              className="fill-amber-500 stroke-white dark:stroke-slate-900"
              strokeWidth={1.2}
            />
          ))}

          {/* Hover Crosshair */}
          {hoverPt && (
            <g>
              <line
                x1={toX(hoverPt.spot)}
                y1={padT}
                x2={toX(hoverPt.spot)}
                y2={padT + innerH}
                stroke="currentColor"
                className="text-slate-400 dark:text-slate-500"
                strokeWidth={1}
              />
              <circle
                cx={toX(hoverPt.spot)}
                cy={toY(hoverPt.pnl)}
                r={4}
                fill={hoverPt.pnl >= 0 ? '#16a34a' : '#dc2626'}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
            </g>
          )}
        </svg>

        {hoverPt && (
          <div className="absolute top-2 right-3 px-2.5 py-1 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-[11px] font-mono shadow-sm">
            <span className="text-slate-500 dark:text-slate-400 mr-2">
              At {hoverPt.spot.toLocaleString('en-IN')}:
            </span>
            <span
              className={`font-bold ${
                hoverPt.pnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatPnlCompact(hoverPt.pnl)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
