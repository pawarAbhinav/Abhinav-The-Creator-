import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { formatCurrencyValue } from '../shared/quantEngine';
import type { BacktestPoint, CurrencyCode } from '../shared/types';

interface EquityCurveChartProps {
  points: BacktestPoint[];
  currency: CurrencyCode;
  isFullScreen?: boolean;
  onOpenFullScreen?: () => void;
  onExitFullScreen?: () => void;
}

function formatPointDateTime(unixSec: number): { top: string; bottom: string; full: string } {
  const d = new Date(unixSec * 1000);
  const datePart = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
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

export const EquityCurveChart: React.FC<EquityCurveChartProps> = ({
  points,
  currency,
  isFullScreen = false,
  onOpenFullScreen,
  onExitFullScreen,
}) => {
  const clipUid = useId().replace(/:/g, '');
  const eqClipId = `eq-clip-${clipUid}`;
  const ddClipId = `dd-clip-${clipUid}`;

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(Math.max(points.length, 40));
  const [endOffset, setEndOffset] = useState<number>(0);
  const [priceZoom, setPriceZoom] = useState<number>(1);
  const [priceOffset, setPriceOffset] = useState<number>(0);

  const MIN_VISIBLE_POINTS = 6;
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

  useEffect(() => {
    setVisibleCount(Math.max(points.length, 40));
    setEndOffset(0);
    setPriceZoom(1);
    setPriceOffset(0);
    setHoverIdx(null);
  }, [points.length]);

  const totalPoints = points.length;
  const clampedVisibleCount = Math.max(
    Math.min(MIN_VISIBLE_POINTS, Math.max(totalPoints, 1)),
    Math.min(visibleCount, Math.max(totalPoints, 1))
  );
  const maxEndOffset = Math.max(0, totalPoints - clampedVisibleCount);
  const clampedEndOffset = Math.max(0, Math.min(endOffset, maxEndOffset));
  const sliceEnd = totalPoints - clampedEndOffset;
  const sliceStart = Math.max(0, sliceEnd - clampedVisibleCount);
  const visiblePoints = useMemo(
    () => points.slice(sliceStart, sliceEnd),
    [points, sliceStart, sliceEnd]
  );

  const width = isFullScreen ? 1320 : 920;
  const padL = 86; // LH Value Scale Gutter
  const padR = 18;
  const padT = 18;
  const equityH = isFullScreen ? 380 : 220;
  const ddH = isFullScreen ? 120 : 82;
  const xAxisH = 36;
  const totalH = equityH + ddH + xAxisH;
  const chartW = width - padL - padR;

  const { autoMinEq, autoMaxEq, maxDd } = useMemo(() => {
    if (visiblePoints.length === 0) return { autoMinEq: 0, autoMaxEq: 100, maxDd: 10 };
    let mn = Infinity;
    let mx = -Infinity;
    let mdd = 2;
    for (const pt of visiblePoints) {
      mn = Math.min(mn, pt.equityUSD, pt.benchmarkUSD);
      mx = Math.max(mx, pt.equityUSD, pt.benchmarkUSD);
      mdd = Math.max(mdd, pt.drawdownPct);
    }
    const span = Math.max(mx - mn, 100);
    return {
      autoMinEq: mn - span * 0.08,
      autoMaxEq: mx + span * 0.08,
      maxDd: Math.ceil(mdd * 1.15),
    };
  }, [visiblePoints]);

  const { minEq, maxEq, autoSpan } = useMemo(() => {
    const baseSpan = Math.max(autoMaxEq - autoMinEq, 1);
    const mid = (autoMinEq + autoMaxEq) / 2 + priceOffset;
    const halfSpan = (baseSpan / 2) / Math.max(0.25, Math.min(6, priceZoom));
    return {
      minEq: mid - halfSpan,
      maxEq: mid + halfSpan,
      autoSpan: baseSpan,
    };
  }, [autoMinEq, autoMaxEq, priceZoom, priceOffset]);

  const xFor = (i: number) => padL + (i / Math.max(visiblePoints.length - 1, 1)) * chartW;
  const yForEq = (v: number) =>
    padT + ((maxEq - v) / Math.max(maxEq - minEq, 1e-6)) * (equityH - padT - 12);
  const yForDd = (d: number) => equityH + 16 + (d / Math.max(maxDd, 1)) * (ddH - 22);

  const eqPath = useMemo(() => {
    return visiblePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yForEq(p.equityUSD).toFixed(1)}`)
      .join(' ');
  }, [visiblePoints, minEq, maxEq]);

  const benchPath = useMemo(() => {
    return visiblePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yForEq(p.benchmarkUSD).toFixed(1)}`)
      .join(' ');
  }, [visiblePoints, minEq, maxEq]);

  const ddAreaPath = useMemo(() => {
    if (visiblePoints.length === 0) return '';
    const baseY = equityH + 16;
    const line = visiblePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yForDd(p.drawdownPct).toFixed(1)}`)
      .join(' ');
    return `${line} L ${xFor(visiblePoints.length - 1).toFixed(1)} ${baseY} L ${xFor(0).toFixed(1)} ${baseY} Z`;
  }, [visiblePoints, maxDd]);

  const xTimeTicks = useMemo(() => {
    if (visiblePoints.length === 0) return [];
    const targetTicks = visiblePoints.length <= 20 ? 5 : 7;
    const step = Math.max(1, Math.floor(visiblePoints.length / targetTicks));
    const ticks: Array<{ idx: number; x: number; top: string; bottom: string }> = [];
    for (let i = Math.floor(step / 2); i < visiblePoints.length; i += step) {
      const fmt = formatPointDateTime(visiblePoints[i].time);
      ticks.push({ idx: i, x: xFor(i), top: fmt.top, bottom: fmt.bottom });
    }
    return ticks;
  }, [visiblePoints, chartW]);

  const activePt =
    hoverIdx !== null && visiblePoints[hoverIdx]
      ? visiblePoints[hoverIdx]
      : visiblePoints[visiblePoints.length - 1];

  const zoomTime = (factor: number) => {
    if (totalPoints <= 1) return;
    const minPts = Math.min(MIN_VISIBLE_POINTS, totalPoints);
    setVisibleCount((prev) => {
      const base = Math.max(minPts, Math.min(totalPoints, prev));
      const raw = Math.round(base * factor);
      const next = raw === base ? (factor < 1 ? base - 1 : base + 1) : raw;
      return Math.max(minPts, Math.min(totalPoints, next));
    });
  };
  const panTime = (barsDelta: number) => {
    setEndOffset((prev) => Math.max(0, Math.min(maxEndOffset, prev + barsDelta)));
  };
  const zoomPrice = (factor: number) => {
    setPriceZoom((prev) => Math.max(0.25, Math.min(6, Number((prev * factor).toFixed(3)))));
  };
  const scrollPrice = (direction: 1 | -1) => {
    const curSpan = autoSpan / Math.max(0.25, priceZoom);
    setPriceOffset((prev) => prev + direction * curSpan * 0.14);
  };
  const resetView = () => {
    setVisibleCount(Math.max(totalPoints, 40));
    setEndOffset(0);
    setPriceZoom(1);
    setPriceOffset(0);
  };

  const isModifiedView =
    clampedEndOffset > 0 ||
    Math.abs(priceZoom - 1) > 0.01 ||
    Math.abs(priceOffset) > 1e-6 ||
    (totalPoints > MIN_VISIBLE_POINTS && clampedVisibleCount < totalPoints);

  const latestWheelRef = useRef({
    totalPoints,
    maxEndOffset,
    autoSpan,
    priceZoom,
    clampedVisibleCount,
    clampedEndOffset,
    chartW,
  });
  latestWheelRef.current = {
    totalPoints,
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
        totalPoints: tot,
        maxEndOffset: maxOff,
        autoSpan: span,
        priceZoom: pz,
        clampedVisibleCount: curVisible,
        clampedEndOffset: curEndOff,
        chartW: curChartW,
      } = latestWheelRef.current;
      if (tot <= 1) return;
      e.preventDefault();
      const targetEl = svgRef.current || container;
      const rect = targetEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = ((e.clientX - rect.left) / rect.width) * width;

      const deltaNorm =
        e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
      const deltaXNorm =
        e.deltaMode === 1 ? e.deltaX * 32 : e.deltaMode === 2 ? e.deltaX * 240 : e.deltaX;

      if (relX <= padL) {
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

      if (Math.abs(deltaXNorm) > Math.abs(deltaNorm) || e.shiftKey) {
        const delta = Math.abs(deltaXNorm) > Math.abs(deltaNorm) ? deltaXNorm : deltaNorm;
        const barStep = Math.max(1, Math.round(curVisible * 0.1));
        setEndOffset((prev) =>
          Math.max(0, Math.min(maxOff, prev + (delta < 0 ? barStep : -barStep)))
        );
        return;
      }

      if (e.altKey) {
        const curSpan = span / Math.max(0.25, pz);
        setPriceOffset((prev) => prev + (deltaNorm < 0 ? 1 : -1) * curSpan * 0.1);
        return;
      }

      if (deltaNorm === 0) return;
      const minPts = Math.min(MIN_VISIBLE_POINTS, tot);
      const clampedDelta = Math.max(-220, Math.min(220, deltaNorm));
      const factor = Math.exp(clampedDelta * 0.0024);
      let nextVisible = Math.round(curVisible * factor);
      if (nextVisible === curVisible) {
        nextVisible = deltaNorm < 0 ? curVisible - 1 : curVisible + 1;
      }
      nextVisible = Math.max(minPts, Math.min(tot, nextVisible));
      if (nextVisible === curVisible) return;

      const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(curChartW, 1)));
      const nextMaxOff = Math.max(0, tot - nextVisible);

      setVisibleCount(nextVisible);
      if (curEndOff === 0 && frac >= 0.85) {
        setEndOffset(0);
      } else {
        const oldSliceEnd = tot - curEndOff;
        const oldSliceStart = oldSliceEnd - curVisible;
        const cursorPt = oldSliceStart + frac * curVisible;
        const nextSliceEnd = cursorPt + (1 - frac) * nextVisible;
        const nextEndOff = Math.round(tot - nextSliceEnd);
        setEndOffset(Math.max(0, Math.min(nextMaxOff, nextEndOff)));
      }
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [width, padL]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (visiblePoints.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: relX <= padL ? 'PRICE_AXIS' : 'PLOT',
      startX: e.clientX,
      startY: e.clientY,
      startEndOffset: clampedEndOffset,
      startPriceOffset: priceOffset,
      startPriceZoom: priceZoom,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (visiblePoints.length === 0) return;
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
      const pxPerPt = (rect.width * (chartW / width)) / Math.max(visiblePoints.length - 1, 1);
      const ptsMoved = Math.round(dx / Math.max(pxPerPt, 1));
      setEndOffset(Math.max(0, Math.min(maxEndOffset, dragRef.current.startEndOffset + ptsMoved)));

      const currentSpan = autoSpan / Math.max(0.25, priceZoom);
      const plotPxH = rect.height * ((equityH - padT - 12) / totalH);
      const valPerPx = currentSpan / Math.max(plotPxH, 1);
      setPriceOffset(dragRef.current.startPriceOffset + dy * valPerPx);
      return;
    }

    const idx = Math.round(((relX - padL) / chartW) * (visiblePoints.length - 1));
    if (idx >= 0 && idx < visiblePoints.length) setHoverIdx(idx);
    else setHoverIdx(null);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const mode = dragRef.current.mode;
    const dist = Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY);
    if (mode !== 'NONE') {
      dragRef.current.mode = 'NONE';
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (mode === 'PLOT' && dist <= 4 && !isFullScreen && onOpenFullScreen) {
        onOpenFullScreen();
      }
    }
  };

  const hoverAxisLabel =
    hoverIdx !== null && visiblePoints[hoverIdx]
      ? formatPointDateTime(visiblePoints[hoverIdx].time)
      : null;

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            Equity Curve vs. Buy &amp; Hold Benchmark
          </span>
          <span className="text-blue-600 dark:text-blue-400">Strategy Equity</span>
          <span className="text-slate-400">Asset Benchmark</span>
          <span className="text-rose-500">Drawdown %</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">Time:</span>
            <button
              type="button"
              onClick={() => panTime(Math.max(4, Math.round(clampedVisibleCount * 0.25)))}
              disabled={clampedEndOffset >= maxEndOffset}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              ◀
            </button>
            <button
              type="button"
              title="Zoom In (or Scroll Mouse Wheel Up)"
              onClick={() => zoomTime(0.75)}
              disabled={clampedVisibleCount <= Math.min(MIN_VISIBLE_POINTS, totalPoints)}
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomTime(1.33)}
              disabled={clampedVisibleCount >= totalPoints}
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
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
              onClick={() => scrollPrice(1)}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            >
              ▲
            </button>
            <button
              type="button"
              onClick={() => scrollPrice(-1)}
              className="px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            >
              ▼
            </button>
            <button
              type="button"
              onClick={() => zoomPrice(1.25)}
              disabled={priceZoom >= 6}
              className="px-1.5 py-0.5 font-mono font-semibold rounded text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35"
            >
              +
            </button>
            <button
              type="button"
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
              title="Open Equity Chart Full Screen"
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

      {activePt && (
        <div className="flex flex-wrap items-center gap-4 py-1.5 text-xs font-mono tabular-nums">
          <span className="text-slate-600 dark:text-slate-300 font-semibold">
            {formatPointDateTime(activePt.time).full}
          </span>
          <span className="text-blue-600 dark:text-blue-400 font-semibold">
            Equity {formatCurrencyValue(activePt.equityUSD, currency)}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Benchmark {formatCurrencyValue(activePt.benchmarkUSD, currency)}
          </span>
          <span className="text-rose-600 dark:text-rose-400">
            DD -{activePt.drawdownPct.toFixed(2)}%
          </span>
        </div>
      )}

      <div ref={chartContainerRef} className="relative w-full">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${totalH}`}
          className={`w-full h-auto mt-1 select-none touch-none ${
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
          <clipPath id={eqClipId}>
            <rect x={padL} y={padT} width={chartW} height={equityH - padT - 4} />
          </clipPath>
          <clipPath id={ddClipId}>
            <rect x={padL} y={equityH + 14} width={chartW} height={ddH - 14} />
          </clipPath>
        </defs>

        {/* Left-Hand (LH) Interactive Value Scale Zone */}
        <rect
          x={0}
          y={padT}
          width={padL}
          height={equityH - padT}
          fill="transparent"
          className="cursor-ns-resize"
        />
        <line
          x1={padL}
          y1={padT}
          x2={padL}
          y2={equityH + ddH}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
        />

        {[0, 0.25, 0.5, 0.75, 1].map((f, idx) => {
          const val = minEq + (maxEq - minEq) * f;
          const y = yForEq(val);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800/80"
                strokeDasharray="2 3"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                className="fill-slate-500 dark:fill-slate-400 font-mono"
              >
                {formatCurrencyValue(val, currency, true)}
              </text>
            </g>
          );
        })}

        <g clipPath={`url(#${eqClipId})`}>
          <path d={benchPath} fill="none" stroke="#94a3b8" strokeWidth="1.4" strokeDasharray="4 3" />
          <path d={eqPath} fill="none" stroke="#3b82f6" strokeWidth="2.2" />
        </g>

        {/* Drawdown divider & area with LH labels */}
        <line
          x1={padL}
          y1={equityH + 16}
          x2={width - padR}
          y2={equityH + 16}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
        />
        <g clipPath={`url(#${ddClipId})`}>
          <path d={ddAreaPath} fill="#f43f5e" fillOpacity="0.22" stroke="#f43f5e" strokeWidth="1.2" />
        </g>
        <text
          x={padL - 8}
          y={equityH + 26}
          textAnchor="end"
          fontSize="10"
          className="fill-slate-500 dark:fill-slate-400 font-mono"
        >
          0.0%
        </text>
        <text
          x={padL - 8}
          y={equityH + ddH - 6}
          textAnchor="end"
          fontSize="10"
          className="fill-rose-500 font-mono"
        >
          -{maxDd.toFixed(1)}%
        </text>

        {/* Bottom Date & Time X-Axis */}
        <line
          x1={padL}
          y1={equityH + ddH}
          x2={width - padR}
          y2={equityH + ddH}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
        />
        <text
          x={padL - 8}
          y={equityH + ddH + 14}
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
              y1={padT}
              x2={t.x}
              y2={equityH + ddH}
              stroke="currentColor"
              className="text-slate-100 dark:text-slate-800/50"
              strokeDasharray="2 4"
            />
            <line
              x1={t.x}
              y1={equityH + ddH}
              x2={t.x}
              y2={equityH + ddH + 4}
              stroke="currentColor"
              className="text-slate-400 dark:text-slate-600"
            />
            <text
              x={t.x}
              y={equityH + ddH + 15}
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              className="fill-slate-600 dark:fill-slate-300 font-mono"
            >
              {t.top}
            </text>
            <text
              x={t.x}
              y={equityH + ddH + 27}
              textAnchor="middle"
              fontSize="9"
              className="fill-slate-400 dark:fill-slate-500 font-mono"
            >
              {t.bottom}
            </text>
          </g>
        ))}

        {hoverIdx !== null && visiblePoints[hoverIdx] && hoverAxisLabel && (
          <g>
            <line
              x1={xFor(hoverIdx)}
              y1={padT}
              x2={xFor(hoverIdx)}
              y2={equityH + ddH}
              stroke="#64748b"
              strokeDasharray="2 2"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yForEq(visiblePoints[hoverIdx].equityUSD)}
              r="4"
              fill="#3b82f6"
            />
            <rect
              x={Math.max(padL, Math.min(width - padR - 114, xFor(hoverIdx) - 57))}
              y={equityH + ddH + 3}
              width={114}
              height={20}
              rx="4"
              fill="#1e293b"
            />
            <text
              x={Math.max(padL + 57, Math.min(width - padR - 57, xFor(hoverIdx)))}
              y={equityH + ddH + 16.5}
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              className="fill-white font-mono"
            >
              {hoverAxisLabel.full}
            </text>
          </g>
        )}
      </svg>
      </div>
    </div>
  );
};
