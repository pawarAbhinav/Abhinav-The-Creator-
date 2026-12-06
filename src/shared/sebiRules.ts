import type { MarketInstrument } from './types';

export type SebiRulePhase = 'ACTIVE' | 'UPCOMING';

export type SebiRuleCategory =
  | 'INDEX_TRADING'
  | 'FNO_RISK'
  | 'ALGO_API'
  | 'SETTLEMENT_MARGIN';

export interface SebiRuleEntry {
  id: string;
  code: string;
  title: string;
  phase: SebiRulePhase;
  category: SebiRuleCategory;
  effectiveWindow: string;
  authority: string;
  summary: string;
  impactOnTraders: string;
  enforcedInTerminal: boolean;
  terminalGuardNote: string;
}

export interface MainBenchmarkIndexMeta {
  symbol: string;
  displayName: string;
  exchange: 'NSE' | 'BSE';
  futuresSymbol: string;
  expiryCycle: 'WEEKLY_AND_MONTHLY' | 'MONTHLY_ONLY';
  expiryDay: string;
  strikeStep: number;
  lotSize: number;
}

export const MAIN_BENCHMARK_INDICES_META: MainBenchmarkIndexMeta[] = [
  {
    symbol: 'NIFTY50',
    displayName: 'NIFTY 50',
    exchange: 'NSE',
    futuresSymbol: 'NIFTY_FUT',
    expiryCycle: 'WEEKLY_AND_MONTHLY',
    expiryDay: 'Tuesday',
    strikeStep: 50,
    lotSize: 65,
  },
  {
    symbol: 'BANKNIFTY',
    displayName: 'NIFTY BANK',
    exchange: 'NSE',
    futuresSymbol: 'BANKNIFTY_FUT',
    expiryCycle: 'MONTHLY_ONLY',
    expiryDay: 'Last Tuesday',
    strikeStep: 100,
    lotSize: 30,
  },
  {
    symbol: 'SENSEX',
    displayName: 'BSE SENSEX',
    exchange: 'BSE',
    futuresSymbol: 'SENSEX_FUT',
    expiryCycle: 'WEEKLY_AND_MONTHLY',
    expiryDay: 'Thursday',
    strikeStep: 100,
    lotSize: 20,
  },
  {
    symbol: 'BANKEX',
    displayName: 'BSE BANKEX',
    exchange: 'BSE',
    futuresSymbol: 'BANKEX_FUT',
    expiryCycle: 'MONTHLY_ONLY',
    expiryDay: 'Last Thursday',
    strikeStep: 100,
    lotSize: 30,
  },
  {
    symbol: 'MIDCPNIFTY',
    displayName: 'NIFTY MID SELECT',
    exchange: 'NSE',
    futuresSymbol: 'MIDCPNIFTY_FUT',
    expiryCycle: 'MONTHLY_ONLY',
    expiryDay: 'Last Tuesday',
    strikeStep: 25,
    lotSize: 120,
  },
  {
    symbol: 'FINNIFTY',
    displayName: 'NIFTY FIN SERVICE',
    exchange: 'NSE',
    futuresSymbol: 'FINNIFTY_FUT',
    expiryCycle: 'MONTHLY_ONLY',
    expiryDay: 'Last Tuesday',
    strikeStep: 50,
    lotSize: 60,
  },
];

export const SEBI_RULES_CATALOG: SebiRuleEntry[] = [
  {
    id: 'sebi-idx-spot-ban',
    code: 'SEBI / NSE / BSE · Cash Rule',
    title: 'Spot Indices Are Non-Tradable Main Benchmarks',
    phase: 'ACTIVE',
    category: 'INDEX_TRADING',
    effectiveWindow: 'Enforced · All Indian Market Sessions',
    authority: 'SEBI / NSE / BSE',
    summary:
      'NIFTY 50, BANKNIFTY, SENSEX, BANKEX, NIFTY Midcap Select, and NIFTY Financial Services are main market benchmark indices — not direct cash-market stocks. You cannot buy or sell a spot index directly.',
    impactOnTraders:
      'Spot index charts act as the primary underlying reference for market direction, indicators, and option Greeks, while all live execution happens exclusively through Index Futures (*_FUT) or CE/PE Options.',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Direct spot BUY/SELL orders on INDICES are blocked in the Order Ticket & API; algo engines auto-route index signals to their Futures contracts.',
  },
  {
    id: 'sebi-weekly-expiry',
    code: 'SEBI/HO/MRD/TPD/CIR/P/2024/132',
    title: 'One Weekly Index Option Expiry Per Exchange',
    phase: 'ACTIVE',
    category: 'FNO_RISK',
    effectiveWindow: 'Effective Nov 20, 2024',
    authority: 'SEBI · Derivatives Division',
    summary:
      'To curb expiry-day speculative frenzy, each exchange is restricted to one weekly benchmark index option contract: NIFTY 50 on NSE and SENSEX on BSE.',
    impactOnTraders:
      'BANKNIFTY, FINNIFTY, MIDCPNIFTY, and BANKEX weekly options are discontinued and now trade strictly on Monthly expiry schedules.',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Option Chain Desk dynamically restricts BANKNIFTY, FINNIFTY, MIDCPNIFTY & BANKEX to Monthly expiries while preserving Weekly+Monthly for NIFTY50 & SENSEX.',
  },
  {
    id: 'sebi-contract-size-15l',
    code: 'SEBI/HO/MRD/TPD/CIR/P/2024/132',
    title: 'Increased Minimum Derivatives Contract Size (₹15L–₹20L)',
    phase: 'ACTIVE',
    category: 'FNO_RISK',
    effectiveWindow: 'Effective Nov 20, 2024',
    authority: 'SEBI · Market Regulation',
    summary:
      'Minimum notional contract value at introduction for index F&O was raised from ₹5–₹10 Lakh to ₹15–₹20 Lakh, calibrated via revised exchange lot sizes.',
    impactOnTraders:
      'Higher capital per lot ensures institutional suitability across NIFTY (Lot 65), BANKNIFTY (Lot 30), FINNIFTY (Lot 60), MIDCPNIFTY (Lot 120), SENSEX (Lot 20), and BANKEX (Lot 30).',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Pre-trade order checker displays live INR contract notional against the ₹15,00,000 SEBI F&O lot threshold.',
  },
  {
    id: 'sebi-upfront-option-premium',
    code: 'SEBI/HO/MRD/TPD/CIR/P/2024/132',
    title: '100% Upfront Collection of Option Buyer Premium',
    phase: 'ACTIVE',
    category: 'SETTLEMENT_MARGIN',
    effectiveWindow: 'Effective Feb 1, 2025',
    authority: 'SEBI / Clearing Corporations',
    summary:
      'Trading members and clearing corporations must collect 100% of the option premium upfront from option buyers before order execution.',
    impactOnTraders:
      'Intraday leverage or margin-funding for buying Call (CE) or Put (PE) options is prohibited; full cash/collateral value of Premium × Lot Size must be available upfront.',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Option Chain & Order Ticket validate full upfront notional premium plus flat ₹20/order brokerage on both BUY and SELL orders.',
  },
  {
    id: 'sebi-elm-calendar-spread',
    code: 'SEBI/HO/MRD/TPD/CIR/P/2024/132',
    title: 'Expiry-Day +2% Additional ELM & Calendar Spread Removal',
    phase: 'ACTIVE',
    category: 'SETTLEMENT_MARGIN',
    effectiveWindow: 'Effective Nov 20, 2024 / Feb 2025',
    authority: 'SEBI / NCL / ICCL',
    summary:
      'Short index options attract an additional 2% Extreme Loss Margin (ELM) on expiry day, and calendar spread margin benefits are removed on expiry day for expiring legs.',
    impactOnTraders:
      'Option writers carrying overnight or expiry-day hedges face higher peak margin requirements when rolling or closing expiring legs.',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Option Chain highlights expiry-day risk and contract days-to-expiry in real time across NSE, BSE, NFO & MCX.',
  },
  {
    id: 'sebi-retail-algo-framework',
    code: 'SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013',
    title: 'Retail Algo Trading: Static IP, Algo ID & 10 OPS Limit',
    phase: 'ACTIVE',
    category: 'ALGO_API',
    effectiveWindow: 'Effective Aug 1, 2025 · Phased Broker Rollout',
    authority: 'SEBI · MIRSD',
    summary:
      'All retail API-based algorithmic orders require static IP whitelisting, Exchange-approved Algo ID tagging, daily OAuth/session expiry, and a 10 orders/second API rate cap for unregistered retail scripts.',
    impactOnTraders:
      'White-box (open logic) vs Black-box (proprietary/RA) algos must register through approved brokers, with every automated order traceable by unique Order & Algo IDs.',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Every algo fill logs unique Order IDs, Algo Strategy IDs, full IST timestamps, and AES-256-GCM encrypted broker API connectivity in the Vault.',
  },
  {
    id: 'sebi-risk-disclosure',
    code: 'SEBI/HO/MIRSD/DoP/P/CIR/2023/80',
    title: 'Mandatory F&O Risk Disclosure & Brokerage Transparency',
    phase: 'ACTIVE',
    category: 'FNO_RISK',
    effectiveWindow: 'Enforced · All F&O Platforms',
    authority: 'SEBI',
    summary:
      '9 out of 10 individual traders in the equity F&O segment incurred net losses, with transaction costs (brokerage, STT, GST, exchange fees, stamp duty) eroding a major share of gross profits.',
    impactOnTraders:
      'Platforms must highlight flat per-order brokerage (₹20/order on BUY & SELL), realized net P&L after fees, and mandatory stop-loss / profit-lock discipline.',
    enforcedInTerminal: true,
    terminalGuardNote:
      'Flat ₹20/order fee is deducted per BUY and SELL leg across all F&O, Equity, Currency, and MCX orders and shown in Tax & Audit Logs.',
  },
  {
    id: 'sebi-futeq-delta-oi',
    code: 'SEBI Consultation / Upcoming 2025–2026',
    title: 'Delta-Based Open Interest (FutEq) & Intraday OI Monitoring',
    phase: 'UPCOMING',
    category: 'FNO_RISK',
    effectiveWindow: 'Upcoming Phased Rollout (2025–2026)',
    authority: 'SEBI · Secondary Market Advisory',
    summary:
      'Transitioning derivatives open-interest measurement from gross notional to Future-Equivalent (FutEq / Delta-weighted) OI with entity-level intraday net ₹1,500 Cr / gross ₹10,000 Cr index limits.',
    impactOnTraders:
      'Reduces sudden cash-and-carry F&O ban distortions by weighting deep OTM options by true option delta rather than full strike notional.',
    enforcedInTerminal: false,
    terminalGuardNote:
      'Option Chain already calculates live Black-Scholes Delta/Gamma/Theta/Vega per strike in preparation for FutEq OI tracking.',
  },
  {
    id: 'sebi-t0-instant-settlement',
    code: 'SEBI/HO/MRD/MRD-PoD-2/P/CIR/2024/18',
    title: 'Optional T+0 & Instant Equity Settlement Expansion',
    phase: 'UPCOMING',
    category: 'SETTLEMENT_MARGIN',
    effectiveWindow: 'Upcoming Expansion · Top 500 Liquid Stocks',
    authority: 'SEBI / Depositories & CCs',
    summary:
      'Following the initial T+0 beta in top 25 scrips, SEBI is expanding same-day optional T+0 settlement across the top 500 liquid equities by market capitalization.',
    impactOnTraders:
      'Allows instant same-day cash and share settlement, reducing overnight counterparty risk and unlocking capital velocity for intraday & swing desks.',
    enforcedInTerminal: false,
    terminalGuardNote:
      'Reports & Tax Vault tracks same-day STCG/intraday settlement timestamps in IST.',
  },
  {
    id: 'sebi-upi-block-asba',
    code: 'SEBI/HO/MRD/MRD-PoD-2/P/CIR/2023/99',
    title: 'UPI Block / ASBA Mechanism for Secondary Market Trading',
    phase: 'UPCOMING',
    category: 'SETTLEMENT_MARGIN',
    effectiveWindow: 'Upcoming Retail Broker Adoption',
    authority: 'SEBI / NPCI / Clearing Corp',
    summary:
      'Investors can block funds directly inside their bank account via UPI for secondary equity/F&O settlement without transferring idle cash to broker pool accounts.',
    impactOnTraders:
      'Protects client capital from broker insolvency risk while earning savings interest until settlement debit.',
    enforcedInTerminal: false,
    terminalGuardNote:
      'Security Vault prepares broker API session scopes & segregated margin utilization reporting.',
  },
  {
    id: 'sebi-algo-killswitch-audit',
    code: 'SEBI Retail Algo Phase-II Standards',
    title: 'Mandatory Broker Kill-Switch SLA & Black-Box Algo Audit',
    phase: 'UPCOMING',
    category: 'ALGO_API',
    effectiveWindow: 'Upcoming 2026 Compliance Milestone',
    authority: 'SEBI / NSE / BSE',
    summary:
      'Brokers must enforce automated latency-bounded kill switches for runaway algos, mandatory annual system/security audits for black-box algos, and 2FA-bound daily API session resets.',
    impactOnTraders:
      'Protects automated trading accounts from fat-finger loops, stale quotes, or runaway stop-loss cascades.',
    enforcedInTerminal: false,
    terminalGuardNote:
      'Vault enforces 2FA (TOTP) + AES-256-GCM encryption; Strategy Desk exposes per-strategy Pause & Manual Close controls.',
  },
  {
    id: 'sebi-fno-preopen-strike-grid',
    code: 'SEBI Derivatives Market Structure Proposal',
    title: 'Derivatives Pre-Open / Closing Auction & Strike Rationalization',
    phase: 'UPCOMING',
    category: 'INDEX_TRADING',
    effectiveWindow: 'Proposed 2026–2027 Exchange Rollout',
    authority: 'SEBI · Derivatives Advisory Committee',
    summary:
      'Standardizing pre-open & closing auction sessions for index/stock futures and rationalizing far-OTM strike intervals to concentrate liquidity near ATM strikes.',
    impactOnTraders:
      'Tighter bid-ask spreads near the market open/close and lower slippage on index futures & weekly option rolls.',
    enforcedInTerminal: false,
    terminalGuardNote:
      'Option Chain focuses on the 21 most liquid strikes centered around live ATM using exchange strike steps.',
  },
];

export function isSpotIndexInstrument(inst: Pick<MarketInstrument, 'assetClass' | 'symbol'>): boolean {
  return inst.assetClass === 'INDICES';
}

export function getIndexMeta(symbol: string): MainBenchmarkIndexMeta | undefined {
  const clean = symbol.toUpperCase().replace(/_FUT$/, '');
  const normalized = clean === 'NIFTY' ? 'NIFTY50' : clean;
  return MAIN_BENCHMARK_INDICES_META.find((m) => m.symbol === normalized);
}

export interface SebiOrderComplianceResult {
  allowed: boolean;
  blockers: string[];
  warnings: string[];
  notionalINR: number;
  minFnoNotionalINR: number;
  futuresAlternative: string | null;
  expiryRuleSummary: string;
}

export function evaluateSebiOrderCompliance(params: {
  instrument: MarketInstrument;
  quantity: number;
  price: number;
  isOptionOrder: boolean;
  optionType?: 'CE' | 'PE';
}): SebiOrderComplianceResult {
  const { instrument, quantity, price, isOptionOrder } = params;
  const blockers: string[] = [];
  const warnings: string[] = [];
  const safeQty = Math.max(1, Number(quantity) || 1);
  const safePrice = Math.max(0, Number(price) || instrument.price || 0);
  const notionalINR = safePrice * safeQty;
  const minFnoNotionalINR = 1_500_000; // SEBI ₹15 Lakh benchmark notional

  const meta = getIndexMeta(instrument.symbol);
  const futuresAlternative = meta ? meta.futuresSymbol : null;

  if (isSpotIndexInstrument(instrument) && !isOptionOrder) {
    blockers.push(
      `SEBI / Exchange Rule: Spot index ${instrument.symbol} (${instrument.name}) is a non-tradable main benchmark. Direct BUY/SELL on spot indices is prohibited in Indian markets — trade ${
        futuresAlternative || `${instrument.symbol}_FUT`
      } (Futures) or ${instrument.symbol} Option Chain (CE/PE).`
    );
  }

  if (isOptionOrder) {
    warnings.push(
      'SEBI Upfront Premium Rule: 100% of option premium must be collected upfront; zero intraday leverage on option buying.'
    );
  }

  if (
    (instrument.assetClass === 'FNO' || isOptionOrder) &&
    instrument.derivativeSegment !== 'CURRENCY' &&
    notionalINR > 0 &&
    notionalINR < minFnoNotionalINR &&
    !isOptionOrder
  ) {
    warnings.push(
      `Order notional ₹${Math.round(notionalINR).toLocaleString('en-IN')} is below SEBI ₹15,00,000 index contract benchmark; verify lot multiplier.`
    );
  }

  const expiryRuleSummary = meta
    ? meta.expiryCycle === 'WEEKLY_AND_MONTHLY'
      ? `${meta.displayName}: Weekly (${meta.expiryDay}) & Monthly Expiries Allowed (SEBI Compliant)`
      : `${meta.displayName}: Monthly Only (${meta.expiryDay}) — Weekly Discontinued by SEBI`
    : instrument.assetClass === 'FNO' || instrument.assetClass === 'STOCKS'
    ? 'Monthly Expiry Series (Last Tuesday NSE Cycle)'
    : `${instrument.exchange} Regulated Contract`;

  return {
    allowed: blockers.length === 0,
    blockers,
    warnings,
    notionalINR,
    minFnoNotionalINR,
    futuresAlternative,
    expiryRuleSummary,
  };
}
