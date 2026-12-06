import type { OptionPayoffCategory, OptionPayoffStrategyId } from './types';

export interface StrategyLegTemplate {
  side: 'BUY' | 'SELL';
  optionType: 'CE' | 'PE';
  /** Strike offset in strike steps relative to anchor strike (ATM or user selected strike). */
  strikeStepOffset: number;
  ratio: number;
  expirySlot?: 'NEAR' | 'NEXT';
}

export interface OptionPayoffStrategyDef {
  id: OptionPayoffStrategyId;
  name: string;
  category: OptionPayoffCategory;
  shortDesc: string;
  legs: StrategyLegTemplate[];
  thumbnailType?: 'STANDARD' | 'CALENDAR_CALL' | 'CALENDAR_PUT';
}

export const OPTION_PAYOFF_CATEGORIES: Array<{
  id: OptionPayoffCategory;
  label: string;
}> = [
  { id: 'BULLISH', label: 'Bullish' },
  { id: 'BEARISH', label: 'Bearish' },
  { id: 'NEUTRAL', label: 'Neutral' },
  { id: 'OTHERS', label: 'Others' },
];

export const OPTION_PAYOFF_STRATEGIES: OptionPayoffStrategyDef[] = [
  // ===================== BULLISH (10) =====================
  {
    id: 'BUY_CALL',
    name: 'Buy Call',
    category: 'BULLISH',
    shortDesc: 'BUY 1x ATM CE',
    legs: [{ side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 }],
  },
  {
    id: 'SELL_PUT',
    name: 'Sell Put',
    category: 'BULLISH',
    shortDesc: 'SELL 1x ATM PE',
    legs: [{ side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1 }],
  },
  {
    id: 'BULL_CALL_SPREAD',
    name: 'Bull Call Spread',
    category: 'BULLISH',
    shortDesc: 'BUY 1x ATM CE · SELL 1x OTM+2 CE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'BULL_PUT_SPREAD',
    name: 'Bull Put Spread',
    category: 'BULLISH',
    shortDesc: 'SELL 1x ATM PE · BUY 1x OTM-2 PE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
    ],
  },
  {
    id: 'CALL_RATIO_BACK_SPREAD',
    name: 'Call Ratio Back Spread',
    category: 'BULLISH',
    shortDesc: 'SELL 1x ATM CE · BUY 2x OTM+1 CE',
    legs: [
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 1, ratio: 2 },
    ],
  },
  {
    id: 'LONG_CALENDAR_CALLS',
    name: 'Long Calendar with Calls',
    category: 'BULLISH',
    shortDesc: 'SELL 1x ATM CE (Near) · BUY 1x ATM CE (Next)',
    thumbnailType: 'CALENDAR_CALL',
    legs: [
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1, expirySlot: 'NEAR' },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1, expirySlot: 'NEXT' },
    ],
  },
  {
    id: 'BULL_CONDOR',
    name: 'Bull Condor',
    category: 'BULLISH',
    shortDesc: 'BUY ATM CE · SELL OTM+1 CE · SELL OTM+2 CE · BUY OTM+3 CE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 3, ratio: 1 },
    ],
  },
  {
    id: 'BULL_BUTTERFLY',
    name: 'Bull Butterfly',
    category: 'BULLISH',
    shortDesc: 'BUY 1x ATM CE · SELL 2x OTM+1 CE · BUY 1x OTM+2 CE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 1, ratio: 2 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'RANGE_FORWARD',
    name: 'Range Forward',
    category: 'BULLISH',
    shortDesc: 'SELL 1x OTM-1 PE · BUY 1x OTM+1 CE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
    ],
  },
  {
    id: 'LONG_SYNTHETIC_FUTURE',
    name: 'Long Synthetic Future',
    category: 'BULLISH',
    shortDesc: 'BUY 1x ATM CE · SELL 1x ATM PE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },

  // ===================== BEARISH (10) =====================
  {
    id: 'BUY_PUT',
    name: 'Buy Put',
    category: 'BEARISH',
    shortDesc: 'BUY 1x ATM PE',
    legs: [{ side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 }],
  },
  {
    id: 'SELL_CALL',
    name: 'Sell Call',
    category: 'BEARISH',
    shortDesc: 'SELL 1x ATM CE',
    legs: [{ side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1 }],
  },
  {
    id: 'BEAR_CALL_SPREAD',
    name: 'Bear Call Spread',
    category: 'BEARISH',
    shortDesc: 'SELL 1x ATM CE · BUY 1x OTM+2 CE',
    legs: [
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'BEAR_PUT_SPREAD',
    name: 'Bear Put Spread',
    category: 'BEARISH',
    shortDesc: 'BUY 1x ATM PE · SELL 1x OTM-2 PE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
    ],
  },
  {
    id: 'PUT_RATIO_BACK_SPREAD',
    name: 'Put Ratio Back Spread',
    category: 'BEARISH',
    shortDesc: 'SELL 1x ATM PE · BUY 2x OTM-1 PE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -1, ratio: 2 },
    ],
  },
  {
    id: 'LONG_CALENDAR_PUTS',
    name: 'Long Calendar with Puts',
    category: 'BEARISH',
    shortDesc: 'SELL 1x ATM PE (Near) · BUY 1x ATM PE (Next)',
    thumbnailType: 'CALENDAR_PUT',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1, expirySlot: 'NEAR' },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1, expirySlot: 'NEXT' },
    ],
  },
  {
    id: 'BEAR_CONDOR',
    name: 'Bear Condor',
    category: 'BEARISH',
    shortDesc: 'BUY OTM-3 PE · SELL OTM-2 PE · SELL OTM-1 PE · BUY ATM PE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -3, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },
  {
    id: 'BEAR_BUTTERFLY',
    name: 'Bear Butterfly',
    category: 'BEARISH',
    shortDesc: 'BUY 1x OTM-2 PE · SELL 2x OTM-1 PE · BUY 1x ATM PE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -1, ratio: 2 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },
  {
    id: 'RISK_REVERSAL',
    name: 'Risk Reversal',
    category: 'BEARISH',
    shortDesc: 'BUY 1x OTM-1 PE · SELL 1x OTM+1 CE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
    ],
  },
  {
    id: 'SHORT_SYNTHETIC_FUTURE',
    name: 'Short Synthetic Future',
    category: 'BEARISH',
    shortDesc: 'SELL 1x ATM CE · BUY 1x ATM PE',
    legs: [
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },

  // ===================== NEUTRAL (8) =====================
  {
    id: 'SHORT_STRADDLE',
    name: 'Short Straddle',
    category: 'NEUTRAL',
    shortDesc: 'SELL 1x ATM CE · SELL 1x ATM PE',
    legs: [
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },
  {
    id: 'IRON_BUTTERFLY',
    name: 'Iron Butterfly',
    category: 'NEUTRAL',
    shortDesc: 'SELL ATM CE/PE · BUY OTM+2 CE · BUY OTM-2 PE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'SHORT_STRANGLE',
    name: 'Short Strangle',
    category: 'NEUTRAL',
    shortDesc: 'SELL 1x OTM-2 PE · SELL 1x OTM+2 CE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'SHORT_IRON_CONDOR',
    name: 'Short Iron Condor',
    category: 'NEUTRAL',
    shortDesc: 'BUY OTM-4 PE · SELL OTM-2 PE · SELL OTM+2 CE · BUY OTM+4 CE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -4, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 4, ratio: 1 },
    ],
  },
  {
    id: 'BATMAN',
    name: 'Batman',
    category: 'NEUTRAL',
    shortDesc: 'BUY OTM-1 PE · SELL 2x OTM-2 PE · BUY OTM+1 CE · SELL 2x OTM+2 CE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 2 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 2 },
    ],
  },
  {
    id: 'DOUBLE_PLATEAU',
    name: 'Double Plateau',
    category: 'NEUTRAL',
    shortDesc: 'Twin Call & Put Iron Condors (Double Flat Peaks)',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -4, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -3, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 3, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 4, ratio: 1 },
    ],
  },
  {
    id: 'JADE_LIZARD',
    name: 'Jade Lizard',
    category: 'NEUTRAL',
    shortDesc: 'SELL OTM-1 PE · SELL OTM+1 CE · BUY OTM+2 CE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'REVERSE_JADE_LIZARD',
    name: 'Reverse Jade Lizard',
    category: 'NEUTRAL',
    shortDesc: 'SELL OTM+1 CE · SELL OTM-1 PE · BUY OTM-2 PE',
    legs: [
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 1, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -1, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
    ],
  },

  // ===================== OTHERS (8) =====================
  {
    id: 'CALL_RATIO_SPREAD',
    name: 'Call Ratio Spread',
    category: 'OTHERS',
    shortDesc: 'BUY 1x ATM CE · SELL 2x OTM+1 CE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 1, ratio: 2 },
    ],
  },
  {
    id: 'PUT_RATIO_SPREAD',
    name: 'Put Ratio Spread',
    category: 'OTHERS',
    shortDesc: 'BUY 1x ATM PE · SELL 2x OTM-1 PE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -1, ratio: 2 },
    ],
  },
  {
    id: 'LONG_STRADDLE',
    name: 'Long Straddle',
    category: 'OTHERS',
    shortDesc: 'BUY 1x ATM CE · BUY 1x ATM PE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },
  {
    id: 'LONG_IRON_BUTTERFLY',
    name: 'Long Iron Butterfly',
    category: 'OTHERS',
    shortDesc: 'BUY ATM CE/PE · SELL OTM+2 CE · SELL OTM-2 PE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'LONG_STRANGLE',
    name: 'Long Strangle',
    category: 'OTHERS',
    shortDesc: 'BUY 1x OTM-2 PE · BUY 1x OTM+2 CE',
    legs: [
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
    ],
  },
  {
    id: 'LONG_IRON_CONDOR',
    name: 'Long Iron Condor',
    category: 'OTHERS',
    shortDesc: 'SELL OTM-4 PE · BUY OTM-2 PE · BUY OTM+2 CE · SELL OTM+4 CE',
    legs: [
      { side: 'SELL', optionType: 'PE', strikeStepOffset: -4, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: -2, ratio: 1 },
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 2, ratio: 1 },
      { side: 'SELL', optionType: 'CE', strikeStepOffset: 4, ratio: 1 },
    ],
  },
  {
    id: 'STRIP',
    name: 'Strip',
    category: 'OTHERS',
    shortDesc: 'BUY 1x ATM CE · BUY 2x ATM PE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 1 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 2 },
    ],
  },
  {
    id: 'STRAP',
    name: 'Strap',
    category: 'OTHERS',
    shortDesc: 'BUY 2x ATM CE · BUY 1x ATM PE',
    legs: [
      { side: 'BUY', optionType: 'CE', strikeStepOffset: 0, ratio: 2 },
      { side: 'BUY', optionType: 'PE', strikeStepOffset: 0, ratio: 1 },
    ],
  },
];

export const OPTION_PAYOFF_STRATEGY_MAP: Record<
  OptionPayoffStrategyId,
  OptionPayoffStrategyDef
> = Object.fromEntries(
  OPTION_PAYOFF_STRATEGIES.map((s) => [s.id, s])
) as Record<OptionPayoffStrategyId, OptionPayoffStrategyDef>;
