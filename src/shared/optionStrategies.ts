import { computeBlackScholesPrice } from './quantEngine';
import {
  OPTION_PAYOFF_CATEGORIES,
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
  type OptionPayoffStrategyDef,
  type StrategyLegTemplate,
} from './optionStrategyDefs';
import type { OptionChainSnapshot } from './types';

export {
  OPTION_PAYOFF_CATEGORIES,
  OPTION_PAYOFF_STRATEGIES,
  OPTION_PAYOFF_STRATEGY_MAP,
  type OptionPayoffStrategyDef,
  type StrategyLegTemplate,
};

export interface ResolvedStrategyLeg {
  id: string;
  side: 'BUY' | 'SELL';
  optionType: 'CE' | 'PE';
  strike: number;
  ratio: number;
  ltp: number;
  expirySlot: 'NEAR' | 'NEXT';
  expiryLabel: string;
}

export function resolveStrategyLegsFromChain(
  strategy: OptionPayoffStrategyDef,
  chain: OptionChainSnapshot,
  nearExpiryLabel: string,
  nextExpiryLabel?: string,
  anchorStrikeOverride?: number | null
): ResolvedStrategyLeg[] {
  const rows = chain.rows;
  if (!rows || rows.length === 0) return [];
  const step = Math.max(0.0001, chain.strikeStep || 50);
  const atmRow =
    (anchorStrikeOverride
      ? rows.reduce((best, r) =>
          Math.abs(r.strike - anchorStrikeOverride) < Math.abs(best.strike - anchorStrikeOverride)
            ? r
            : best
        )
      : rows.find((r) => r.isATM)) || rows[Math.floor(rows.length / 2)];
  const atmIndex = rows.findIndex((r) => r.strike === atmRow.strike);

  const iv = Math.max(0.08, (chain.atmIV || 15) / 100);
  const nearT = Math.max(1, chain.daysToExpiry || 5) / 365;
  const nextT = Math.max(nearT + 7 / 365, nearT * 2.2);

  return strategy.legs.map((tpl, idx) => {
    const targetIdx = Math.max(0, Math.min(rows.length - 1, atmIndex + tpl.strikeStepOffset));
    const row = rows[targetIdx];
    const strike = row ? row.strike : atmRow.strike + tpl.strikeStepOffset * step;
    const isNear = (tpl.expirySlot ?? 'NEAR') === 'NEAR';

    let ltp = 0;
    if (row) {
      ltp = tpl.optionType === 'CE' ? row.call.ltp : row.put.ltp;
    } else {
      ltp = computeBlackScholesPrice(chain.spotPrice, strike, nearT, iv, tpl.optionType === 'CE');
    }

    if (!isNear) {
      // Price next expiry leg smoothly using Black-Scholes calendar carry differential
      const bsNear = computeBlackScholesPrice(
        chain.spotPrice,
        strike,
        nearT,
        iv,
        tpl.optionType === 'CE'
      );
      const bsNext = computeBlackScholesPrice(
        chain.spotPrice,
        strike,
        nextT,
        iv,
        tpl.optionType === 'CE'
      );
      ltp = Math.max(0.05, Number((ltp + Math.max(0.5, bsNext - bsNear)).toFixed(2)));
    }

    return {
      id: `${strategy.id}-${idx}`,
      side: tpl.side,
      optionType: tpl.optionType,
      strike,
      ratio: tpl.ratio,
      ltp: Number(Math.max(0.05, ltp).toFixed(2)),
      expirySlot: isNear ? 'NEAR' : 'NEXT',
      expiryLabel: isNear ? nearExpiryLabel : nextExpiryLabel || nearExpiryLabel,
    };
  });
}

export function evaluateLegsPayoffAtSpot(
  legs: Pick<ResolvedStrategyLeg, 'side' | 'optionType' | 'strike' | 'ratio' | 'ltp' | 'expirySlot'>[],
  spotAtExpiry: number,
  lotMultiplier = 1,
  iv = 0.16
): number {
  let total = 0;
  for (const leg of legs) {
    const sign = leg.side === 'BUY' ? 1 : -1;
    let exitValue = 0;
    if (leg.expirySlot === 'NEXT') {
      // Far-expiry leg still carries time value at near-term expiry
      exitValue = computeBlackScholesPrice(
        spotAtExpiry,
        leg.strike,
        14 / 365,
        iv,
        leg.optionType === 'CE'
      );
    } else {
      exitValue =
        leg.optionType === 'CE'
          ? Math.max(0, spotAtExpiry - leg.strike)
          : Math.max(0, leg.strike - spotAtExpiry);
    }
    total += sign * (exitValue - leg.ltp) * leg.ratio * lotMultiplier;
  }
  return total;
}

export interface StrategyPayoffSummary {
  points: Array<{ spot: number; pnl: number }>;
  maxProfit: number | 'UNLIMITED';
  maxLoss: number | 'UNLIMITED';
  breakevens: number[];
  netPremium: number; // positive = Net Credit, negative = Net Debit
}

export function analyzeStrategyPayoff(
  legs: Pick<ResolvedStrategyLeg, 'side' | 'optionType' | 'strike' | 'ratio' | 'ltp' | 'expirySlot'>[],
  spotPrice: number,
  strikeStep: number,
  lotMultiplier = 1,
  iv = 0.16
): StrategyPayoffSummary {
  if (legs.length === 0) {
    return { points: [], maxProfit: 0, maxLoss: 0, breakevens: [], netPremium: 0 };
  }

  const strikes = legs.map((l) => l.strike);
  const minK = Math.min(...strikes, spotPrice);
  const maxK = Math.max(...strikes, spotPrice);
  const span = Math.max(strikeStep * 6, (maxK - minK) * 0.9, spotPrice * 0.08);
  const lowSpot = Math.max(strikeStep * 0.5, minK - span);
  const highSpot = maxK + span;
  const steps = 120;

  const points: Array<{ spot: number; pnl: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const s = lowSpot + ((highSpot - lowSpot) * i) / steps;
    points.push({
      spot: Number(s.toFixed(2)),
      pnl: Number(evaluateLegsPayoffAtSpot(legs, s, lotMultiplier, iv).toFixed(2)),
    });
  }

  let netCallSlope = 0;
  let netPutSlope = 0;
  let netPremium = 0;
  for (const leg of legs) {
    const sign = leg.side === 'BUY' ? 1 : -1;
    netPremium += -sign * leg.ltp * leg.ratio * lotMultiplier;
    if (leg.expirySlot !== 'NEXT') {
      if (leg.optionType === 'CE') netCallSlope += sign * leg.ratio;
      else netPutSlope += sign * leg.ratio;
    }
  }

  const rawMax = Math.max(...points.map((p) => p.pnl));
  const rawMin = Math.min(...points.map((p) => p.pnl));

  const maxProfit: number | 'UNLIMITED' =
    netCallSlope > 0 || netPutSlope > 0 ? 'UNLIMITED' : Number(rawMax.toFixed(2));
  const maxLoss: number | 'UNLIMITED' =
    netCallSlope < 0 || netPutSlope < 0 ? 'UNLIMITED' : Number(rawMin.toFixed(2));

  const breakevens: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const p1 = points[i - 1];
    const p2 = points[i];
    if ((p1.pnl < 0 && p2.pnl >= 0) || (p1.pnl > 0 && p2.pnl <= 0)) {
      const denom = p2.pnl - p1.pnl;
      if (Math.abs(denom) > 1e-9) {
        const be = p1.spot + ((0 - p1.pnl) / denom) * (p2.spot - p1.spot);
        breakevens.push(Number(be.toFixed(2)));
      }
    }
  }

  return {
    points,
    maxProfit,
    maxLoss,
    breakevens,
    netPremium: Number(netPremium.toFixed(2)),
  };
}

/**
 * Generates clean normalized payoff points (spot around 100) for rendering exact
 * two-tone green/red mini payoff cards matching the strategy gallery symbols.
 */
export function buildThumbnailPayoffPoints(
  strategy: OptionPayoffStrategyDef
): Array<{ x: number; y: number }> {
  const spot0 = 100;
  const step = 3.2;
  const iv = 0.28;
  const nearT = 14 / 365;
  const nextT = 42 / 365;

  if (strategy.thumbnailType === 'CALENDAR_CALL' || strategy.thumbnailType === 'CALENDAR_PUT') {
    const isCall = strategy.thumbnailType === 'CALENDAR_CALL';
    const cost =
      computeBlackScholesPrice(spot0, spot0, nextT, iv, isCall) -
      computeBlackScholesPrice(spot0, spot0, nearT, iv, isCall);
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 56; i++) {
      const s = 84 + (32 * i) / 56;
      const farVal = computeBlackScholesPrice(s, spot0, 28 / 365, iv, isCall);
      const nearIntrinsic = isCall ? Math.max(0, s - spot0) : Math.max(0, spot0 - s);
      const pnl = farVal - nearIntrinsic - cost * 0.85;
      pts.push({ x: s, y: pnl });
    }
    return pts;
  }

  // Compute realistic Black-Scholes entry premiums for normalized legs
  const normLegs = strategy.legs.map((tpl) => {
    const strike = spot0 + tpl.strikeStepOffset * step;
    const bs = computeBlackScholesPrice(spot0, strike, 30 / 365, iv, tpl.optionType === 'CE');
    return {
      ...tpl,
      strike,
      ltp: bs,
    };
  });

  // Fine credit/debit centering for clean visual fidelity matching standard strategy icons
  let shift = 0;
  if (strategy.id === 'RANGE_FORWARD') shift = 0.55;
  else if (strategy.id === 'RISK_REVERSAL') shift = -0.55;
  else if (strategy.id === 'JADE_LIZARD' || strategy.id === 'REVERSE_JADE_LIZARD') shift = 1.6;
  else if (strategy.id === 'CALL_RATIO_SPREAD' || strategy.id === 'PUT_RATIO_SPREAD') shift = 1.4;
  else if (strategy.id === 'CALL_RATIO_BACK_SPREAD' || strategy.id === 'PUT_RATIO_BACK_SPREAD')
    shift = -1.1;
  else if (strategy.id === 'BATMAN' || strategy.id === 'DOUBLE_PLATEAU') shift = -0.35;

  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 84; i++) {
    const s = 84 + (32 * i) / 84;
    let pnl = shift;
    for (const leg of normLegs) {
      const sign = leg.side === 'BUY' ? 1 : -1;
      const val =
        leg.optionType === 'CE' ? Math.max(0, s - leg.strike) : Math.max(0, leg.strike - s);
      pnl += sign * (val - leg.ltp) * leg.ratio;
    }
    pts.push({ x: s, y: pnl });
  }
  return pts;
}
