import {
  BASE_EXCHANGE_HOLIDAYS,
  getExchangeHolidaySet,
  isExchangeOpenWithHolidays,
} from './marketCalendar';
import { OPTION_PAYOFF_STRATEGY_MAP } from './optionStrategyDefs';
import type {
  AssetClass,
  BacktestPoint,
  BacktestRequest,
  BacktestResult,
  BacktestStrikeSelection,
  BacktestTrade,
  BacktestTradeMode,
  CandleBar,
  CurrencyCode,
  CurrencyInfo,
  ExchangeHolidayEntry,
  ExpirySeries,
  MarketInstrument,
  OptionChainRow,
  OptionChainSnapshot,
  Timeframe,
} from './types';

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  INR: { code: 'INR', symbol: '₹', label: 'Indian Rupee', rateFromUSD: 92.51, decimals: 2 },
};

export const FLAT_BROKERAGE_INR = 20;

export function getFlatBrokerageUSD(): number {
  return Number((FLAT_BROKERAGE_INR / CURRENCIES.INR.rateFromUSD).toFixed(6));
}

export function isExchangeOpen(
  exchange: string,
  now = new Date(),
  holidays: ExchangeHolidayEntry[] = BASE_EXCHANGE_HOLIDAYS
): boolean {
  return isExchangeOpenWithHolidays(exchange, now, holidays);
}

export function toUSD(amount: number, nativeCurrency: CurrencyCode): number {
  const rate = CURRENCIES[nativeCurrency]?.rateFromUSD ?? 1;
  return amount / rate;
}

export function fromUSD(amountUSD: number, targetCurrency: CurrencyCode): number {
  const rate = CURRENCIES[targetCurrency]?.rateFromUSD ?? 1;
  return amountUSD * rate;
}

export function formatCurrencyValue(
  amountUSD: number,
  displayCurrency: CurrencyCode = 'INR',
  compact = false
): string {
  const info = CURRENCIES[displayCurrency] ?? CURRENCIES.INR;
  const safeAmount = typeof amountUSD === 'number' && Number.isFinite(amountUSD) ? amountUSD : 0;
  const converted = safeAmount * info.rateFromUSD;
  const abs = Math.abs(converted);
  const sign = converted < 0 ? '-' : '';
  if (compact && abs >= 1_000_000) {
    return `${sign}${info.symbol}${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (compact && abs >= 10_000) {
    return `${sign}${info.symbol}${(abs / 1_000).toFixed(1)}K`;
  }
  const locale = 'en-IN';
  return `${sign}${info.symbol}${abs.toLocaleString(locale, {
    minimumFractionDigits: info.decimals,
    maximumFractionDigits: info.decimals,
  })}`;
}

export function formatNativePrice(price: number, nativeCurrency: CurrencyCode): string {
  const info = CURRENCIES[nativeCurrency] ?? CURRENCIES.INR;
  const safePrice = typeof price === 'number' && Number.isFinite(price) ? price : 0;
  const decimals = safePrice < 10 ? 4 : safePrice < 150 ? 2 : info.decimals;
  return `${info.symbol}${safePrice.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatPointDiff(
  change: number | undefined,
  price: number,
  prevClose?: number
): string {
  const safePrice = typeof price === 'number' && Number.isFinite(price) ? price : 0;
  const rawDiff =
    typeof change === 'number' && Number.isFinite(change)
      ? change
      : typeof prevClose === 'number' && Number.isFinite(prevClose) && prevClose > 0
      ? safePrice - prevClose
      : 0;
  const decimals = Math.abs(safePrice) > 0 && Math.abs(safePrice) < 10 ? 4 : 2;
  const rounded = Number(rawDiff.toFixed(decimals));
  const sign = rounded >= 0 ? '+' : '-';
  return `${sign}${Math.abs(rounded).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function getDerivativeSegment(
  inst: MarketInstrument
): 'EQUITY_INDEX' | 'EQUITY_STOCK' | 'CURRENCY' | 'COMMODITY' {
  if (inst.derivativeSegment) return inst.derivativeSegment;
  if (inst.assetClass === 'CURRENCY') return 'CURRENCY';
  if (inst.assetClass === 'COMMODITIES') return 'COMMODITY';
  if (inst.assetClass === 'STOCKS') return 'EQUITY_STOCK';
  if (inst.assetClass === 'INDICES') return 'EQUITY_INDEX';
  const sym = inst.symbol.toUpperCase();
  if (sym.includes('INR')) return 'CURRENCY';
  if (sym.includes('MCX')) return 'COMMODITY';
  if (sym.includes('NIFTY') || sym.includes('SENSEX') || sym.includes('BANKEX')) {
    return 'EQUITY_INDEX';
  }
  return 'EQUITY_STOCK';
}

export const MAIN_INDIA_INDEX_SYMBOLS = [
  'NIFTY50',
  'BANKNIFTY',
  'SENSEX',
  'BANKEX',
  'MIDCPNIFTY',
  'FINNIFTY',
] as const;

export function getBaseUnderlyingSymbol(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper === 'NIFTY_FUT' || upper === 'NIFTY') return 'NIFTY50';
  return upper.replace(/_FUT$/, '');
}

export function getFuturesSymbol(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper.endsWith('_FUT')) return upper;
  return upper === 'NIFTY50' || upper === 'NIFTY' ? 'NIFTY_FUT' : `${upper}_FUT`;
}

export function isNonTradableSpotIndex(instOrSymbol: MarketInstrument | string): boolean {
  if (typeof instOrSymbol === 'string') {
    const upper = instOrSymbol.toUpperCase();
    return (MAIN_INDIA_INDEX_SYMBOLS as readonly string[]).includes(upper);
  }
  return instOrSymbol.assetClass === 'INDICES';
}

export const INITIAL_INSTRUMENTS: MarketInstrument[] = [
  // INDICES (Live Indian NSE/BSE Main Benchmark Indices — Non-Tradable Spot; Trade via Futures or Options)
  {
    symbol: 'NIFTY50',
    name: 'NIFTY 50 Index',
    assetClass: 'INDICES',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 25945.45,
    price: 25945.45,
    prevClose: 25819.25,
    change: 126.2,
    changePct: 0.49,
    high: 25974.95,
    low: 25733.5,
    volume: 342800000,
    lotSize: 65,
    volatility: 0.145,
    hasOptions: true,
    sector: 'Broad Market Benchmark Index',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'BANKNIFTY',
    name: 'NIFTY Bank Index',
    assetClass: 'INDICES',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 63885.75,
    price: 63885.75,
    prevClose: 63703.25,
    change: 182.5,
    changePct: 0.29,
    high: 64104.75,
    low: 63471.35,
    volume: 198400000,
    lotSize: 30,
    volatility: 0.185,
    hasOptions: true,
    sector: 'Banking Benchmark Index',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'FINNIFTY',
    name: 'NIFTY Financial Services',
    assetClass: 'INDICES',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 28927.85,
    price: 28927.85,
    prevClose: 28764.95,
    change: 162.9,
    changePct: 0.57,
    high: 28990.0,
    low: 28690.0,
    volume: 89200000,
    lotSize: 60,
    volatility: 0.16,
    hasOptions: true,
    sector: 'Financial Benchmark Index',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'MIDCPNIFTY',
    name: 'NIFTY Midcap Select',
    assetClass: 'INDICES',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 14386.55,
    price: 14386.55,
    prevClose: 14236.1,
    change: 150.45,
    changePct: 1.06,
    high: 14410.0,
    low: 14220.0,
    volume: 74500000,
    lotSize: 120,
    volatility: 0.175,
    hasOptions: true,
    sector: 'Midcap Benchmark Index',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'SENSEX',
    name: 'BSE SENSEX 30',
    assetClass: 'INDICES',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'SPOT',
    exchange: 'BSE',
    nativeCurrency: 'INR',
    basePrice: 84465.38,
    price: 84465.38,
    prevClose: 83938.28,
    change: 527.1,
    changePct: 0.63,
    high: 84560.0,
    low: 83820.0,
    volume: 112500000,
    lotSize: 20,
    volatility: 0.14,
    hasOptions: true,
    sector: 'Large Cap Benchmark Index',
    marketStatus: isExchangeOpen('BSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'BANKEX',
    name: 'BSE BANKEX Index',
    assetClass: 'INDICES',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'SPOT',
    exchange: 'BSE',
    nativeCurrency: 'INR',
    basePrice: 71920.66,
    price: 71920.66,
    prevClose: 71637.22,
    change: 283.44,
    changePct: 0.4,
    high: 72154.92,
    low: 71449.81,
    volume: 48600000,
    lotSize: 30,
    volatility: 0.185,
    hasOptions: true,
    sector: 'BSE Banking Benchmark Index',
    marketStatus: isExchangeOpen('BSE') ? 'OPEN' : 'CLOSED',
  },
  // INDIAN STOCKS (NSE Verified Close: Nov 20, 2026)
  {
    symbol: 'RELIANCE',
    name: 'Reliance Industries Ltd',
    assetClass: 'STOCKS',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 1377.5,
    price: 1377.5,
    prevClose: 1362.4,
    change: 15.1,
    changePct: 1.11,
    high: 1383.2,
    low: 1358.9,
    volume: 14200000,
    lotSize: 500,
    volatility: 0.22,
    hasOptions: true,
    sector: 'Energy & Telecom',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'TCS',
    name: 'Tata Consultancy Services',
    assetClass: 'STOCKS',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 2568.9,
    price: 2568.9,
    prevClose: 2517.3,
    change: 51.6,
    changePct: 2.05,
    high: 2580.0,
    low: 2515.0,
    volume: 2850000,
    lotSize: 225,
    volatility: 0.19,
    hasOptions: true,
    sector: 'IT Services',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'HDFCBANK',
    name: 'HDFC Bank Ltd',
    assetClass: 'STOCKS',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 866.2,
    price: 866.2,
    prevClose: 846.2,
    change: 20.0,
    changePct: 2.36,
    high: 869.4,
    low: 845.5,
    volume: 16800000,
    lotSize: 650,
    volatility: 0.18,
    hasOptions: true,
    sector: 'Private Banking',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'INFY',
    name: 'Infosys Limited',
    assetClass: 'STOCKS',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 1098.0,
    price: 1098.0,
    prevClose: 1112.4,
    change: -14.4,
    changePct: -1.29,
    high: 1116.0,
    low: 1093.2,
    volume: 6940000,
    lotSize: 400,
    volatility: 0.21,
    hasOptions: true,
    sector: 'IT Services',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'ICICIBANK',
    name: 'ICICI Bank Ltd',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 1640.0,
    price: 1640.0,
    prevClose: 1608.9,
    change: 31.1,
    changePct: 1.93,
    high: 1645.0,
    low: 1600.9,
    volume: 17973342,
    lotSize: 700,
    volatility: 0.2,
    hasOptions: true,
    sector: 'Private Banking',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'SBIN',
    name: 'State Bank of India',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 1165.1,
    price: 1165.1,
    prevClose: 1156.0,
    change: 9.1,
    changePct: 0.79,
    high: 1174.9,
    low: 1144.0,
    volume: 17524838,
    lotSize: 750,
    volatility: 0.23,
    hasOptions: true,
    sector: 'PSU Banking',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'BHARTIARTL',
    name: 'Bharti Airtel Ltd',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 2161.7,
    price: 2161.7,
    prevClose: 2144.0,
    change: 17.7,
    changePct: 0.83,
    high: 2164.8,
    low: 2131.0,
    volume: 5284404,
    lotSize: 475,
    volatility: 0.21,
    hasOptions: true,
    sector: 'Telecom',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'AXISBANK',
    name: 'Axis Bank Ltd',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 1446.0,
    price: 1446.0,
    prevClose: 1380.8,
    change: 65.2,
    changePct: 4.72,
    high: 1450.0,
    low: 1368.8,
    volume: 21477017,
    lotSize: 625,
    volatility: 0.22,
    hasOptions: true,
    sector: 'Private Banking',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'KOTAKBANK',
    name: 'Kotak Mahindra Bank Ltd',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 515.8,
    price: 515.8,
    prevClose: 503.0,
    change: 12.8,
    changePct: 2.54,
    high: 516.6,
    low: 499.0,
    volume: 18943576,
    lotSize: 2000,
    volatility: 0.19,
    hasOptions: true,
    sector: 'Private Banking',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'LT',
    name: 'Larsen & Toubro Ltd',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 4144.6,
    price: 4144.6,
    prevClose: 4156.0,
    change: -11.4,
    changePct: -0.27,
    high: 4170.0,
    low: 4129.1,
    volume: 2154352,
    lotSize: 175,
    volatility: 0.2,
    hasOptions: true,
    sector: 'Engineering & Infra',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'ITC',
    name: 'ITC Limited',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 309.0,
    price: 309.0,
    prevClose: 309.25,
    change: -0.25,
    changePct: -0.08,
    high: 311.0,
    low: 306.5,
    volume: 28278608,
    lotSize: 1725,
    volatility: 0.16,
    hasOptions: true,
    sector: 'FMCG',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'TATAMOTORS',
    name: 'Tata Motors Passenger Vehicles',
    assetClass: 'STOCKS',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'SPOT',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    basePrice: 261.35,
    price: 261.35,
    prevClose: 262.1,
    change: -0.75,
    changePct: -0.29,
    high: 264.0,
    low: 260.0,
    volume: 13667727,
    lotSize: 1600,
    volatility: 0.26,
    hasOptions: true,
    sector: 'Automobiles',
    marketStatus: isExchangeOpen('NSE') ? 'OPEN' : 'CLOSED',
  },

  // MCX COMMODITIES (GOLD, SILVER, ENERGY & METALS - INR)
  {
    symbol: 'MCXGOLD',
    name: 'MCX Gold Futures (10g)',
    assetClass: 'COMMODITIES',
    exchange: 'MCX',
    nativeCurrency: 'INR',
    basePrice: 122561.0,
    price: 122561.0,
    prevClose: 127410.0,
    change: -4849.0,
    changePct: -3.81,
    high: 127150.0,
    low: 122100.0,
    volume: 14200,
    lotSize: 1,
    volatility: 0.18,
    hasOptions: true,
    sector: 'Precious Metals',
    marketStatus: isExchangeOpen('MCX') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'MCXSILVER',
    name: 'MCX Silver Futures (1kg)',
    assetClass: 'COMMODITIES',
    exchange: 'MCX',
    nativeCurrency: 'INR',
    basePrice: 148050.0,
    price: 148050.0,
    prevClose: 157420.0,
    change: -9370.0,
    changePct: -5.95,
    high: 157100.0,
    low: 147600.0,
    volume: 22900,
    lotSize: 1,
    volatility: 0.26,
    hasOptions: true,
    sector: 'Precious Metals',
    marketStatus: isExchangeOpen('MCX') ? 'OPEN' : 'CLOSED',
  },

  // F&O CONTRACTS
  {
    symbol: 'NIFTY_FUT',
    name: 'NIFTY Near Month Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 26055.1,
    price: 26055.1,
    prevClose: 25937.0,
    change: 118.1,
    changePct: 0.46,
    high: 26093.0,
    low: 25834.4,
    volume: 1506115,
    lotSize: 65,
    volatility: 0.15,
    hasOptions: true,
    sector: 'Index Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'BANKNIFTY_FUT',
    name: 'BANKNIFTY Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 64075.4,
    price: 64075.4,
    prevClose: 63946.8,
    change: 128.6,
    changePct: 0.2,
    high: 64339.0,
    low: 63672.2,
    volume: 257010,
    lotSize: 30,
    volatility: 0.19,
    hasOptions: true,
    sector: 'Index Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'FINNIFTY_FUT',
    name: 'FINNIFTY Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 29096.2,
    price: 29096.2,
    prevClose: 28911.1,
    change: 185.1,
    changePct: 0.64,
    high: 29140.0,
    low: 28850.0,
    volume: 392000,
    lotSize: 60,
    volatility: 0.16,
    hasOptions: true,
    sector: 'Index Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'MIDCPNIFTY_FUT',
    name: 'MIDCPNIFTY Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 14473.6,
    price: 14473.6,
    prevClose: 14284.9,
    change: 188.7,
    changePct: 1.32,
    high: 14500.0,
    low: 14260.0,
    volume: 428000,
    lotSize: 120,
    volatility: 0.175,
    hasOptions: true,
    sector: 'Index Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'SENSEX_FUT',
    name: 'BSE SENSEX Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'FUTURES',
    exchange: 'BSE',
    nativeCurrency: 'INR',
    basePrice: 84948.5,
    price: 84948.5,
    prevClose: 84486.45,
    change: 462.05,
    changePct: 0.55,
    high: 85050.0,
    low: 84380.0,
    volume: 518000,
    lotSize: 20,
    volatility: 0.14,
    hasOptions: true,
    sector: 'Index Futures',
    marketStatus: isExchangeOpen('BSE') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'BANKEX_FUT',
    name: 'BSE BANKEX Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_INDEX',
    contractType: 'FUTURES',
    exchange: 'BSE',
    nativeCurrency: 'INR',
    basePrice: 72044.63,
    price: 72044.63,
    prevClose: 72044.65,
    change: -0.02,
    changePct: 0.0,
    high: 72150.0,
    low: 71900.0,
    volume: 29400,
    lotSize: 30,
    volatility: 0.185,
    hasOptions: true,
    sector: 'Index Futures',
    marketStatus: isExchangeOpen('BSE') ? 'OPEN' : 'CLOSED',
  },

  // EQUITY DERIVATIVES — INDIAN NSE STOCK FUTURES
  {
    symbol: 'RELIANCE_FUT',
    name: 'Reliance Industries Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 1380.5,
    price: 1380.5,
    prevClose: 1365.4,
    change: 15.1,
    changePct: 1.11,
    high: 1386.2,
    low: 1361.9,
    volume: 4200000,
    lotSize: 500,
    volatility: 0.22,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'TCS_FUT',
    name: 'TCS Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 2586.6,
    price: 2586.6,
    prevClose: 2529.2,
    change: 57.4,
    changePct: 2.27,
    high: 2595.0,
    low: 2525.0,
    volume: 1450000,
    lotSize: 225,
    volatility: 0.19,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'HDFCBANK_FUT',
    name: 'HDFC Bank Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 868.9,
    price: 868.9,
    prevClose: 849.95,
    change: 18.95,
    changePct: 2.23,
    high: 872.0,
    low: 847.0,
    volume: 6150000,
    lotSize: 650,
    volatility: 0.18,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'INFY_FUT',
    name: 'Infosys Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 1100.4,
    price: 1100.4,
    prevClose: 1114.8,
    change: -14.4,
    changePct: -1.29,
    high: 1118.4,
    low: 1095.6,
    volume: 2890000,
    lotSize: 400,
    volatility: 0.21,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'ICICIBANK_FUT',
    name: 'ICICI Bank Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 1643.6,
    price: 1643.6,
    prevClose: 1612.45,
    change: 31.15,
    changePct: 1.93,
    high: 1648.6,
    low: 1604.4,
    volume: 5400000,
    lotSize: 700,
    volatility: 0.2,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'SBIN_FUT',
    name: 'State Bank of India Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 1167.65,
    price: 1167.65,
    prevClose: 1158.55,
    change: 9.1,
    changePct: 0.79,
    high: 1177.5,
    low: 1146.5,
    volume: 6200000,
    lotSize: 750,
    volatility: 0.23,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'BHARTIARTL_FUT',
    name: 'Bharti Airtel Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 2166.45,
    price: 2166.45,
    prevClose: 2148.7,
    change: 17.75,
    changePct: 0.83,
    high: 2169.5,
    low: 2135.7,
    volume: 1920000,
    lotSize: 475,
    volatility: 0.21,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'AXISBANK_FUT',
    name: 'Axis Bank Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 1449.2,
    price: 1449.2,
    prevClose: 1383.85,
    change: 65.35,
    changePct: 4.72,
    high: 1453.2,
    low: 1371.8,
    volume: 7450000,
    lotSize: 625,
    volatility: 0.22,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'KOTAKBANK_FUT',
    name: 'Kotak Bank Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 516.95,
    price: 516.95,
    prevClose: 504.1,
    change: 12.85,
    changePct: 2.54,
    high: 517.75,
    low: 500.1,
    volume: 5820000,
    lotSize: 2000,
    volatility: 0.19,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'LT_FUT',
    name: 'Larsen & Toubro Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 4165.4,
    price: 4165.4,
    prevClose: 4180.6,
    change: -15.2,
    changePct: -0.36,
    high: 4190.0,
    low: 4138.2,
    volume: 940000,
    lotSize: 175,
    volatility: 0.2,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'ITC_FUT',
    name: 'ITC Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 310.25,
    price: 310.25,
    prevClose: 310.5,
    change: -0.25,
    changePct: -0.08,
    high: 312.0,
    low: 308.0,
    volume: 9120000,
    lotSize: 1725,
    volatility: 0.16,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'TATAMOTORS_FUT',
    name: 'Tata Motors PV Near Futures',
    assetClass: 'FNO',
    derivativeSegment: 'EQUITY_STOCK',
    contractType: 'FUTURES',
    exchange: 'NFO',
    nativeCurrency: 'INR',
    basePrice: 263.0,
    price: 263.0,
    prevClose: 264.15,
    change: -1.15,
    changePct: -0.44,
    high: 265.0,
    low: 261.0,
    volume: 4650000,
    lotSize: 1600,
    volatility: 0.26,
    hasOptions: true,
    sector: 'Stock Futures',
    marketStatus: isExchangeOpen('NFO') ? 'OPEN' : 'CLOSED',
  },

  // CURRENCY DERIVATIVES (NSE-CDS INR PAIRS)
  {
    symbol: 'USDINR',
    name: 'USD / INR Currency Spot & CDS',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'SPOT',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 92.67,
    price: 92.67,
    prevClose: 93.295,
    change: -0.625,
    changePct: -0.67,
    high: 93.32,
    low: 92.61,
    volume: 2850000,
    lotSize: 1000,
    volatility: 0.055,
    hasOptions: true,
    sector: 'Currency Derivatives',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'USDINR_FUT',
    name: 'USD / INR Near Month Currency Futures',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'FUTURES',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 92.84,
    price: 92.84,
    prevClose: 93.46,
    change: -0.62,
    changePct: -0.66,
    high: 93.49,
    low: 92.78,
    volume: 3420000,
    lotSize: 1000,
    volatility: 0.055,
    hasOptions: true,
    sector: 'Currency Futures',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'EURINR',
    name: 'EUR / INR Currency Derivatives',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'SPOT',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 101.61,
    price: 101.61,
    prevClose: 102.26,
    change: -0.65,
    changePct: -0.64,
    high: 102.3,
    low: 101.5,
    volume: 640000,
    lotSize: 1000,
    volatility: 0.068,
    hasOptions: true,
    sector: 'Currency Derivatives',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'EURINR_FUT',
    name: 'EUR / INR Near Month Currency Futures',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'FUTURES',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 101.8,
    price: 101.8,
    prevClose: 102.45,
    change: -0.65,
    changePct: -0.63,
    high: 102.49,
    low: 101.68,
    volume: 510000,
    lotSize: 1000,
    volatility: 0.068,
    hasOptions: true,
    sector: 'Currency Futures',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'GBPINR',
    name: 'GBP / INR Currency Derivatives',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'SPOT',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 121.23,
    price: 121.23,
    prevClose: 122.1,
    change: -0.87,
    changePct: -0.71,
    high: 122.15,
    low: 121.1,
    volume: 520000,
    lotSize: 1000,
    volatility: 0.072,
    hasOptions: true,
    sector: 'Currency Derivatives',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'GBPINR_FUT',
    name: 'GBP / INR Near Month Currency Futures',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'FUTURES',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 121.45,
    price: 121.45,
    prevClose: 122.32,
    change: -0.87,
    changePct: -0.71,
    high: 122.37,
    low: 121.32,
    volume: 430000,
    lotSize: 1000,
    volatility: 0.072,
    hasOptions: true,
    sector: 'Currency Futures',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'JPYINR',
    name: 'JPY / INR (100 JPY) Currency Derivatives',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'SPOT',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 58.41,
    price: 58.41,
    prevClose: 58.59,
    change: -0.18,
    changePct: -0.31,
    high: 58.65,
    low: 58.25,
    volume: 390000,
    lotSize: 1000,
    volatility: 0.078,
    hasOptions: true,
    sector: 'Currency Derivatives',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'JPYINR_FUT',
    name: 'JPY / INR Near Month Currency Futures',
    assetClass: 'CURRENCY',
    derivativeSegment: 'CURRENCY',
    contractType: 'FUTURES',
    exchange: 'NSE-CDS',
    nativeCurrency: 'INR',
    basePrice: 58.52,
    price: 58.52,
    prevClose: 58.7,
    change: -0.18,
    changePct: -0.31,
    high: 58.76,
    low: 58.36,
    volume: 315000,
    lotSize: 1000,
    volatility: 0.078,
    hasOptions: true,
    sector: 'Currency Futures',
    marketStatus: isExchangeOpen('NSE-CDS') ? 'OPEN' : 'CLOSED',
  },

  // ADDITIONAL MCX COMMODITY DERIVATIVES (ENERGY & BASE METALS)
  {
    symbol: 'MCXCRUDEOIL',
    name: 'MCX Crude Oil Futures (100 BBL)',
    assetClass: 'COMMODITIES',
    derivativeSegment: 'COMMODITY',
    contractType: 'FUTURES',
    exchange: 'MCX',
    nativeCurrency: 'INR',
    basePrice: 7730.0,
    price: 7730.0,
    prevClose: 7842.0,
    change: -112.0,
    changePct: -1.43,
    high: 7870.0,
    low: 7675.0,
    volume: 42500,
    lotSize: 100,
    volatility: 0.29,
    hasOptions: true,
    sector: 'MCX Energy',
    marketStatus: isExchangeOpen('MCX') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'MCXNATGAS',
    name: 'MCX Natural Gas Futures (1250 mmBtu)',
    assetClass: 'COMMODITIES',
    derivativeSegment: 'COMMODITY',
    contractType: 'FUTURES',
    exchange: 'MCX',
    nativeCurrency: 'INR',
    basePrice: 347.3,
    price: 347.3,
    prevClose: 302.8,
    change: 44.5,
    changePct: 14.7,
    high: 351.5,
    low: 329.8,
    volume: 86400,
    lotSize: 1250,
    volatility: 0.42,
    hasOptions: true,
    sector: 'MCX Energy',
    marketStatus: isExchangeOpen('MCX') ? 'OPEN' : 'CLOSED',
  },
  {
    symbol: 'MCXCOPPER',
    name: 'MCX Copper Futures (2.5 MT)',
    assetClass: 'COMMODITIES',
    derivativeSegment: 'COMMODITY',
    contractType: 'FUTURES',
    exchange: 'MCX',
    nativeCurrency: 'INR',
    basePrice: 1120.7,
    price: 1120.7,
    prevClose: 1149.3,
    change: -28.6,
    changePct: -2.49,
    high: 1145.8,
    low: 1111.3,
    volume: 19800,
    lotSize: 2500,
    volatility: 0.24,
    hasOptions: true,
    sector: 'MCX Base Metals',
    marketStatus: isExchangeOpen('MCX') ? 'OPEN' : 'CLOSED',
  },
];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let s = seed || 123456789;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function getTimeframeSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1m':
      return 60;
    case '3m':
      return 180;
    case '5m':
      return 300;
    case '10m':
      return 600;
    case '15m':
      return 900;
    case '30m':
      return 1800;
    case '1H':
      return 3600;
    case '2H':
      return 7200;
    case '3H':
      return 10800;
    case '1D':
      return 86400;
    case '1W':
      return 604800;
    case '1M':
      return 2592000;
  }
}

export function getTradingBarsPerYear(tf: Timeframe): number {
  switch (tf) {
    case '1D':
      return 252;
    case '1W':
      return 52;
    case '1M':
      return 12;
    default:
      return (252 * 6.5 * 3600) / Math.max(getTimeframeSeconds(tf), 60);
  }
}

export function generateHistoricalCandles(
  instrument: MarketInstrument,
  timeframe: Timeframe,
  barsCount = 160,
  endTimeSec = Math.floor(Date.now() / 1000)
): CandleBar[] {
  const stepSec = getTimeframeSeconds(timeframe);
  const rand = seededRandom(hashSeed(`${instrument.symbol}-${timeframe}`));
  const bars: CandleBar[] = [];

  // Scale volatility per bar
  const barsPerYear = getTradingBarsPerYear(timeframe);
  const barVol = instrument.volatility / Math.sqrt(Math.max(barsPerYear, 12));
  const drift = 0.00018;

  // Walk backward from current price or simulate forward and normalize to current price
  const rawCloses: number[] = [1];
  for (let i = 1; i < barsCount; i++) {
    const u1 = Math.max(rand(), 1e-6);
    const u2 = rand();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const cycle = Math.sin(i / 14) * barVol * 0.35;
    const ret = drift + cycle + z * barVol;
    rawCloses.push(rawCloses[i - 1] * Math.exp(ret));
  }

  const finalScale = instrument.price / rawCloses[rawCloses.length - 1];
  const decimals = instrument.price < 10 ? 4 : 2;
  const round = (v: number) => Number(v.toFixed(decimals));

  for (let i = 0; i < barsCount; i++) {
    const time = endTimeSec - (barsCount - 1 - i) * stepSec;
    const close = rawCloses[i] * finalScale;
    const prevClose = i === 0 ? close * (1 - (rand() - 0.5) * barVol) : rawCloses[i - 1] * finalScale;
    const open = prevClose * (1 + (rand() - 0.5) * barVol * 0.25);
    const wickUp = Math.abs(rand()) * barVol * close * 0.9;
    const wickDown = Math.abs(rand()) * barVol * close * 0.9;
    const high = Math.max(open, close) + wickUp;
    const low = Math.max(0.01, Math.min(open, close) - wickDown);
    const baseVol = Math.max(100, instrument.volume / 180);
    const vol = Math.round(baseVol * (0.5 + rand() * 1.4));
    bars.push({
      time,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume: vol,
    });
  }
  return bars;
}

export function computeEMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) return result;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  result[period - 1] = ema;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

export function computeSMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) result[i] = sum / period;
  }
  return result;
}

const IST_VWAP_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getVwapAnchorKey(unixSec: number, timeframe: Timeframe = '15m'): string {
  const dateStr = IST_VWAP_DATE_FMT.format(new Date(unixSec * 1000)); // YYYY-MM-DD
  if (timeframe === '1D') return dateStr.slice(0, 7); // Monthly anchor for Daily bars
  if (timeframe === '1W' || timeframe === '1M') return dateStr.slice(0, 4); // Yearly anchor for Weekly/Monthly bars
  return dateStr; // Daily IST session anchor for intraday charts
}

export function computeVWAP(
  candles: CandleBar[],
  timeframe: Timeframe = '15m'
): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length === 0) return result;

  let prevKey = '';
  let cumPV = 0;
  let cumVol = 0;

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    const key = getVwapAnchorKey(bar.time, timeframe);
    if (key !== prevKey) {
      prevKey = key;
      cumPV = 0;
      cumVol = 0;
    }
    const typical = (bar.high + bar.low + bar.close) / 3;
    const vol = typeof bar.volume === 'number' && Number.isFinite(bar.volume) && bar.volume > 0 ? bar.volume : 1;
    cumPV += typical * vol;
    cumVol += vol;
    result[i] = cumVol > 0 ? cumPV / cumVol : typical;
  }

  return result;
}

export function computeBollinger(
  values: number[],
  period = 20,
  mult = 2
): { upper: (number | null)[]; middle: (number | null)[]; lower: (number | null)[] } {
  const middle = computeSMA(values, period);
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i]!;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sq += Math.pow(values[j] - mean, 2);
    }
    const std = Math.sqrt(sq / period);
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }
  return { upper, middle, lower };
}

export function computeRSI(values: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) return result;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

export function computeSupertrend(
  candles: CandleBar[],
  period = 10,
  multiplier = 3
): { supertrend: (number | null)[]; direction: (1 | -1 | null)[] } {
  const n = candles.length;
  const supertrend: (number | null)[] = new Array(n).fill(null);
  const direction: (1 | -1 | null)[] = new Array(n).fill(null);
  if (n <= period) return { supertrend, direction };

  const tr: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tr[i] = candles[i].high - candles[i].low;
    } else {
      const h = candles[i].high;
      const l = candles[i].low;
      const pc = candles[i - 1].close;
      tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    }
  }

  let atrSum = 0;
  for (let i = 0; i < period; i++) atrSum += tr[i];
  const atr: (number | null)[] = new Array(n).fill(null);
  atr[period - 1] = atrSum / period;
  for (let i = period; i < n; i++) {
    atr[i] = (atr[i - 1]! * (period - 1) + tr[i]) / period;
  }

  const finalUpper: number[] = new Array(n).fill(0);
  const finalLower: number[] = new Array(n).fill(0);

  for (let i = period - 1; i < n; i++) {
    const a = atr[i]!;
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;

    if (i === period - 1) {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
      direction[i] = candles[i].close >= hl2 ? 1 : -1;
      supertrend[i] = direction[i] === 1 ? finalLower[i] : finalUpper[i];
      continue;
    }

    const prevClose = candles[i - 1].close;
    finalUpper[i] =
      basicUpper < finalUpper[i - 1] || prevClose > finalUpper[i - 1]
        ? basicUpper
        : finalUpper[i - 1];
    finalLower[i] =
      basicLower > finalLower[i - 1] || prevClose < finalLower[i - 1]
        ? basicLower
        : finalLower[i - 1];

    const prevDir = direction[i - 1] ?? 1;
    let dir: 1 | -1 = prevDir;
    if (prevDir === -1 && candles[i].close > finalUpper[i]) dir = 1;
    else if (prevDir === 1 && candles[i].close < finalLower[i]) dir = -1;

    direction[i] = dir;
    supertrend[i] = dir === 1 ? finalLower[i] : finalUpper[i];
  }

  return { supertrend, direction };
}

export function computeMACD(
  values: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): {
  macd: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
} {
  const n = values.length;
  const emaFast = computeEMA(values, fast);
  const emaSlow = computeEMA(values, slow);
  const macd: (number | null)[] = new Array(n).fill(null);

  const validMacdVals: number[] = [];
  const validIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (emaFast[i] !== null && emaSlow[i] !== null) {
      const m = emaFast[i]! - emaSlow[i]!;
      macd[i] = m;
      validMacdVals.push(m);
      validIndices.push(i);
    }
  }

  const sigCompact = computeEMA(validMacdVals, signalPeriod);
  const signal: (number | null)[] = new Array(n).fill(null);
  const histogram: (number | null)[] = new Array(n).fill(null);

  for (let j = 0; j < validIndices.length; j++) {
    const idx = validIndices[j];
    const sigVal = sigCompact[j];
    signal[idx] = sigVal;
    if (sigVal !== null && macd[idx] !== null) {
      histogram[idx] = macd[idx]! - sigVal;
    }
  }

  return { macd, signal, histogram };
}

export function computeIchimoku(
  candles: CandleBar[],
  conversionPeriod = 9,
  basePeriod = 26,
  spanBPeriod = 52,
  displacement = 26
): {
  tenkan: (number | null)[];
  kijun: (number | null)[];
  senkouA: (number | null)[];
  senkouB: (number | null)[];
} {
  const n = candles.length;
  const midpoint = (endIdx: number, len: number): number | null => {
    if (endIdx < len - 1) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = endIdx - len + 1; j <= endIdx; j++) {
      hi = Math.max(hi, candles[j].high);
      lo = Math.min(lo, candles[j].low);
    }
    return (hi + lo) / 2;
  };

  const tenkan: (number | null)[] = new Array(n).fill(null);
  const kijun: (number | null)[] = new Array(n).fill(null);
  const rawSpanA: (number | null)[] = new Array(n).fill(null);
  const rawSpanB: (number | null)[] = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    tenkan[i] = midpoint(i, conversionPeriod);
    kijun[i] = midpoint(i, basePeriod);
    if (tenkan[i] !== null && kijun[i] !== null) {
      rawSpanA[i] = (tenkan[i]! + kijun[i]!) / 2;
    }
    rawSpanB[i] = midpoint(i, spanBPeriod);
  }

  const useDisplacement = n >= spanBPeriod + displacement;
  const senkouA: (number | null)[] = new Array(n).fill(null);
  const senkouB: (number | null)[] = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    const srcIdx = useDisplacement ? i - displacement : i;
    if (srcIdx >= 0) {
      senkouA[i] = rawSpanA[srcIdx];
      senkouB[i] = rawSpanB[srcIdx];
    }
  }

  return { tenkan, kijun, senkouA, senkouB };
}

export function computeVolatilityIndex(
  candles: CandleBar[],
  timeframe: Timeframe,
  period = 14
): (number | null)[] {
  const n = candles.length;
  const result: (number | null)[] = new Array(n).fill(null);
  if (n <= period) return result;

  const barsPerYear = getTradingBarsPerYear(timeframe);
  const annFactor = Math.sqrt(barsPerYear);

  const logRets: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const cPrev = Math.max(candles[i - 1].close, 1e-6);
    const cCurr = Math.max(candles[i].close, 1e-6);
    logRets[i] = Math.log(cCurr / cPrev);
  }

  for (let i = period; i < n; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += logRets[j];
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = logRets[j] - mean;
      sq += d * d;
    }
    const std = Math.sqrt(sq / Math.max(period - 1, 1));
    const vixPct = Math.max(4, Math.min(180, std * annFactor * 100));
    result[i] = Number(vixPct.toFixed(2));
  }

  return result;
}

export interface TraditionalPivots {
  pp: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}

export function computeTraditionalPivotsAuto15(
  candles: CandleBar[],
  windowBars = 15
): TraditionalPivots | null {
  if (candles.length < 3) return null;
  const completedEnd = candles.length > windowBars + 1 ? candles.length - 1 : candles.length;
  const startIdx = Math.max(0, completedEnd - windowBars);
  const slice = candles.slice(startIdx, completedEnd);
  if (slice.length === 0) return null;

  let H = -Infinity;
  let L = Infinity;
  for (const b of slice) {
    H = Math.max(H, b.high);
    L = Math.min(L, b.low);
  }
  const C = slice[slice.length - 1].close;
  const pp = (H + L + C) / 3;
  const range = Math.max(H - L, 1e-6);

  return {
    pp,
    r1: 2 * pp - L,
    s1: 2 * pp - H,
    r2: pp + range,
    s2: pp - range,
    r3: H + 2 * (pp - L),
    s3: L - 2 * (H - pp),
  };
}

export interface SupplyDemandZone {
  type: 'SUPPLY' | 'DEMAND';
  low: number;
  high: number;
  startIndex: number;
  strength: number;
}

export function computeSupplyDemandZones(candles: CandleBar[]): SupplyDemandZone[] {
  const n = candles.length;
  if (n < 12) return [];

  const lastClose = candles[n - 1].close;
  const zones: SupplyDemandZone[] = [];

  for (let i = 3; i < n - 3; i++) {
    const cur = candles[i];
    const bodyLow = Math.min(cur.open, cur.close);
    const bodyHigh = Math.max(cur.open, cur.close);

    // Swing high pivot + downward departure => Supply Zone
    if (
      cur.high >= candles[i - 1].high &&
      cur.high >= candles[i - 2].high &&
      cur.high >= candles[i + 1].high &&
      cur.high >= candles[i + 2].high
    ) {
      const drop = Math.max(0, cur.high - Math.min(candles[i + 1].close, candles[i + 2].close, candles[i + 3].close));
      const zoneHigh = cur.high;
      const zoneLow = Math.max(cur.low, Math.min(bodyHigh, bodyLow + (zoneHigh - bodyLow) * 0.25));
      if (zoneHigh > lastClose * 0.996 && drop > 0) {
        zones.push({
          type: 'SUPPLY',
          low: Math.min(zoneLow, zoneHigh),
          high: zoneHigh,
          startIndex: i,
          strength: drop / Math.max(cur.high - cur.low, 1e-4),
        });
      }
    }

    // Swing low pivot + upward departure => Demand Zone
    if (
      cur.low <= candles[i - 1].low &&
      cur.low <= candles[i - 2].low &&
      cur.low <= candles[i + 1].low &&
      cur.low <= candles[i + 2].low
    ) {
      const rally = Math.max(0, Math.max(candles[i + 1].close, candles[i + 2].close, candles[i + 3].close) - cur.low);
      const zoneLow = cur.low;
      const zoneHigh = Math.min(cur.high, Math.max(bodyLow, bodyHigh - (bodyHigh - zoneLow) * 0.25));
      if (zoneLow < lastClose * 1.004 && rally > 0) {
        zones.push({
          type: 'DEMAND',
          low: zoneLow,
          high: Math.max(zoneLow, zoneHigh),
          startIndex: i,
          strength: rally / Math.max(cur.high - cur.low, 1e-4),
        });
      }
    }
  }

  const supply = zones
    .filter((z) => z.type === 'SUPPLY' && z.high >= lastClose * 0.998)
    .sort((a, b) => Math.abs(a.low - lastClose) - Math.abs(b.low - lastClose))
    .slice(0, 2);

  const demand = zones
    .filter((z) => z.type === 'DEMAND' && z.low <= lastClose * 1.002)
    .sort((a, b) => Math.abs(lastClose - a.high) - Math.abs(lastClose - b.high))
    .slice(0, 2);

  return [...supply, ...demand];
}

export function runBacktestSimulation(
  instrument: MarketInstrument,
  req: BacktestRequest,
  historicalCandles?: CandleBar[]
): BacktestResult {
  const requestedBars = Math.max(80, Math.min(500, req.barsCount));
  const usedLiveHistory = Boolean(historicalCandles && historicalCandles.length >= 60);
  const candles = usedLiveHistory
    ? historicalCandles!.slice(-requestedBars)
    : generateHistoricalCandles(instrument, req.timeframe, requestedBars);

  const closes = candles.map((c) => c.close);
  const emaFast = computeEMA(closes, Math.max(2, req.fastPeriod));
  const emaSlow = computeEMA(closes, Math.max(5, req.slowPeriod));
  const rsi = computeRSI(closes, Math.max(5, req.rsiPeriod));
  const bb = computeBollinger(closes, 20, 2);
  const supertrend = computeSupertrend(candles, 10, 3);
  const macdData = computeMACD(closes, 12, 26, 9);
  const ichimoku = computeIchimoku(candles, 9, 26, 52, 26);
  const rollingVol = computeVolatilityIndex(candles, req.timeframe, 14);

  // Compute rolling VWAP across window chunks
  const vwap: number[] = [];
  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < candles.length; i++) {
    if (i % 24 === 0) {
      cumPV = 0;
      cumV = 0;
    }
    const typical = (candles[i].high + candles[i].low + candles[i].close) / 3;
    cumPV += typical * candles[i].volume;
    cumV += candles[i].volume;
    vwap.push(cumV > 0 ? cumPV / cumV : typical);
  }

  // Rolling 15-bar Traditional Pivot levels for ORB_PIVOT_BREAKOUT
  const pivotSeries: Array<{ pp: number; r1: number; s1: number } | null> = new Array(candles.length).fill(null);
  for (let i = 16; i < candles.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - 15; j < i; j++) {
      hi = Math.max(hi, candles[j].high);
      lo = Math.min(lo, candles[j].low);
    }
    const cPrev = candles[i - 1].close;
    const pp = (hi + lo + cPrev) / 3;
    pivotSeries[i] = {
      pp,
      r1: 2 * pp - lo,
      s1: 2 * pp - hi,
    };
  }

  const tradeMode: BacktestTradeMode = req.tradeMode || 'SPOT_FUTURES';
  const strikeSelection: BacktestStrikeSelection = req.strikeSelection || 'ATM';
  const fixedStrike =
    typeof req.selectedStrike === 'number' && Number.isFinite(req.selectedStrike) && req.selectedStrike > 0
      ? req.selectedStrike
      : null;
  const expiryKind: 'WEEKLY' | 'MONTHLY' = req.expiryKind || 'WEEKLY';
  const isOptionsMode = tradeMode !== 'SPOT_FUTURES';
  const baseSym = getBaseUnderlyingSymbol(instrument.symbol);
  const strikeStep = getOptionStrikeStep(instrument);
  const strikePrecision = strikeStep < 0.02 ? 4 : strikeStep % 1 !== 0 ? 2 : 0;
  const lotSize = Math.max(1, instrument.lotSize || 1);
  const baseExpiryDays = expiryKind === 'WEEKLY' ? 5 : 21;
  const tfSec = getTimeframeSeconds(req.timeframe);
  const baseIV = Math.max(0.06, instrument.volatility || 0.16);
  const priceDecimals = instrument.price < 10 ? 4 : 2;

  const getStrikeOffsetSteps = (sel: BacktestStrikeSelection, optType: 'CE' | 'PE'): number => {
    switch (sel) {
      case 'ITM_1':
        return optType === 'CE' ? -1 : 1;
      case 'ITM_2':
        return optType === 'CE' ? -2 : 2;
      case 'OTM_1':
        return optType === 'CE' ? 1 : -1;
      case 'OTM_2':
        return optType === 'CE' ? 2 : -2;
      default:
        return 0;
    }
  };

  const getOptionPremiumOHLC = (
    bar: CandleBar,
    strike: number,
    optType: 'CE' | 'PE',
    daysLeft: number,
    sigma: number
  ) => {
    const isCall = optType === 'CE';
    const T = Math.max(daysLeft, 0.25) / 365;
    const closePx = computeBlackScholesPrice(bar.close, strike, T, sigma, isCall);
    const highPx = computeBlackScholesPrice(isCall ? bar.high : bar.low, strike, T, sigma, isCall);
    const lowPx = computeBlackScholesPrice(isCall ? bar.low : bar.high, strike, T, sigma, isCall);
    return {
      close: Number(closePx.toFixed(priceDecimals)),
      high: Number(Math.max(closePx, highPx).toFixed(priceDecimals)),
      low: Number(Math.min(closePx, lowPx).toFixed(priceDecimals)),
    };
  };

  const payoffStrategyDef = req.optionPayoffStrategy
    ? OPTION_PAYOFF_STRATEGY_MAP[req.optionPayoffStrategy] ?? null
    : null;
  const isMultiLegMode = Boolean(payoffStrategyDef && (tradeMode === 'OPTIONS_MULTI_LEG' || tradeMode !== 'SPOT_FUTURES'));

  let cashUSD = req.initialCapitalUSD;
  let peakEquityUSD = cashUSD;
  let position: {
    side: 'LONG' | 'SHORT';
    entryPrice: number;
    entryTime: number;
    qty: number;
    lots: number;
    highestSinceEntry: number;
    lowestSinceEntry: number;
    entryFeeUSD: number;
    optionType?: 'CE' | 'PE';
    strike?: number;
    contractSymbol?: string;
    underlyingEntryPrice: number;
    entryBarIdx: number;
    entrySigma: number;
    ivPct?: number;
    multiLegs?: Array<{
      side: 'BUY' | 'SELL';
      optionType: 'CE' | 'PE';
      strike: number;
      ratio: number;
      expiryDaysInit: number;
      entryPremium: number;
    }>;
    entryNotionalUSD?: number;
  } | null = null;

  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestPoint[] = [];
  const slippageFrac = req.slippageBps / 10000;
  const commFrac = req.commissionBps / 10000;
  const baseBenchmarkPrice = closes[0];
  let tradeSeq = 1;
  let ceTradesCount = 0;
  let peTradesCount = 0;

  const evalSignalAt = (i: number): 'LONG' | 'SHORT' | null => {
    const price = closes[i];
    const f = emaFast[i];
    const s = emaSlow[i];
    const pf = emaFast[i - 1];
    const ps = emaSlow[i - 1];
    const r = rsi[i];
    const pr = rsi[i - 1];
    const bUpper = bb.upper[i];
    const bLower = bb.lower[i];
    const stDir = supertrend.direction[i];
    const prevStDir = supertrend.direction[i - 1];
    const macdVal = macdData.macd[i];
    const sigVal = macdData.signal[i];
    const prevMacd = macdData.macd[i - 1];
    const prevSig = macdData.signal[i - 1];
    const tenkan = ichimoku.tenkan[i];
    const kijun = ichimoku.kijun[i];
    const spanA = ichimoku.senkouA[i];
    const spanB = ichimoku.senkouB[i];
    const piv = pivotSeries[i];

    if (req.strategyType === 'EMA_CROSSOVER' && f && s && pf && ps) {
      if (pf <= ps && f > s) return 'LONG';
      if (pf >= ps && f < s) return 'SHORT';
    } else if (req.strategyType === 'RSI_MEAN_REVERSION' && r !== null && pr !== null) {
      if (pr <= 34 && r > 34) return 'LONG';
      if (pr >= 66 && r < 66) return 'SHORT';
    } else if (req.strategyType === 'BOLLINGER_BREAKOUT' && bUpper && bLower) {
      if (price > bUpper && closes[i - 1] <= (bb.upper[i - 1] ?? bUpper)) return 'LONG';
      if (price < bLower && closes[i - 1] >= (bb.lower[i - 1] ?? bLower)) return 'SHORT';
    } else if (req.strategyType === 'VWAP_MOMENTUM' && f && s) {
      if (price > vwap[i] && f > s && closes[i - 1] <= vwap[i - 1]) return 'LONG';
      if (price < vwap[i] && f < s && closes[i - 1] >= vwap[i - 1]) return 'SHORT';
    } else if (req.strategyType === 'PROFIT_LOCK_TRAILING' && f && s && r !== null) {
      if (f > s && r > 48 && r < 68) return 'LONG';
      if (f < s && r < 52 && r > 32) return 'SHORT';
    } else if (req.strategyType === 'SUPERTREND_MOMENTUM' && stDir && prevStDir) {
      if (prevStDir === -1 && stDir === 1) return 'LONG';
      if (prevStDir === 1 && stDir === -1) return 'SHORT';
      if (f && s && stDir === 1 && f > s && (pf ?? f) <= (ps ?? s)) return 'LONG';
      if (f && s && stDir === -1 && f < s && (pf ?? f) >= (ps ?? s)) return 'SHORT';
    } else if (
      req.strategyType === 'MACD_ICHIMOKU_TREND' &&
      macdVal !== null &&
      sigVal !== null &&
      prevMacd !== null &&
      prevSig !== null
    ) {
      const cloudTop = spanA !== null && spanB !== null ? Math.max(spanA, spanB) : price;
      const cloudBot = spanA !== null && spanB !== null ? Math.min(spanA, spanB) : price;
      const tkBull = tenkan !== null && kijun !== null ? tenkan >= kijun : true;
      const tkBear = tenkan !== null && kijun !== null ? tenkan <= kijun : true;
      if (prevMacd <= prevSig && macdVal > sigVal && (price >= cloudBot || tkBull)) return 'LONG';
      if (prevMacd >= prevSig && macdVal < sigVal && (price <= cloudTop || tkBear)) return 'SHORT';
    } else if (req.strategyType === 'ORB_PIVOT_BREAKOUT' && piv) {
      if (price > piv.r1 && closes[i - 1] <= piv.r1) return 'LONG';
      if (price < piv.s1 && closes[i - 1] >= piv.s1) return 'SHORT';
      if (price > piv.pp && closes[i - 1] <= piv.pp && f && s && f > s) return 'LONG';
      if (price < piv.pp && closes[i - 1] >= piv.pp && f && s && f < s) return 'SHORT';
    }
    return null;
  };

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    const price = bar.close;

    // Evaluate exit if in position
    if (position) {
      let curHigh = bar.high;
      let curLow = bar.low;
      let curClose = price;
      let daysLeft = baseExpiryDays;

      if (position.multiLegs && position.multiLegs.length > 0) {
        const elapsedDays = ((i - position.entryBarIdx) * tfSec) / 86400;
        const nearDaysLeft = Math.max(0.25, baseExpiryDays - elapsedDays);
        daysLeft = nearDaysLeft;

        let markPnlNative = 0;
        let markGrossAbsNative = 0;
        for (const ml of position.multiLegs) {
          const legDaysLeft = Math.max(0.25, ml.expiryDaysInit - elapsedDays);
          const legPx = getOptionPremiumOHLC(
            bar,
            ml.strike,
            ml.optionType,
            legDaysLeft,
            position.entrySigma
          ).close;
          const sgn = ml.side === 'BUY' ? 1 : -1;
          markPnlNative += sgn * (legPx - ml.entryPremium) * ml.ratio * position.qty;
          markGrossAbsNative += legPx * ml.ratio * position.qty;
        }

        const markPnlUSD = toUSD(markPnlNative, instrument.nativeCurrency);
        const basisUSD = Math.max(200, position.entryNotionalUSD || 500);
        const pnlPct = markPnlUSD / basisUSD;
        position.highestSinceEntry = Math.max(position.highestSinceEntry, markPnlUSD);
        position.lowestSinceEntry = Math.min(position.lowestSinceEntry, markPnlUSD);

        const slMult = Math.min(0.65, Math.max(0.12, (req.stopLossPct * 12) / 100));
        const tpMult = Math.min(2.5, Math.max(0.25, (req.takeProfitPct * 14) / 100));
        const trailMult = Math.min(0.45, Math.max(0.08, (req.trailingStopPct * 12) / 100));

        let exitReason: BacktestTrade['exitReason'] | null = null;
        if (pnlPct <= -slMult) exitReason = 'STOP_LOSS';
        else if (pnlPct >= tpMult) exitReason = 'TAKE_PROFIT';
        else if (
          req.profitLockEnabled &&
          position.highestSinceEntry > basisUSD * 0.08 &&
          markPnlUSD <= position.highestSinceEntry * (1 - trailMult) &&
          markPnlUSD > 0
        ) {
          exitReason = 'TRAILING_LOCK';
        } else if (nearDaysLeft <= 0.3 || i === candles.length - 1) {
          exitReason = 'SIGNAL_EXIT';
        } else if (i > 25 && payoffStrategyDef) {
          const revSig = evalSignalAt(i);
          if (payoffStrategyDef.category === 'BULLISH' && revSig === 'SHORT') exitReason = 'SIGNAL_EXIT';
          else if (payoffStrategyDef.category === 'BEARISH' && revSig === 'LONG') exitReason = 'SIGNAL_EXIT';
          else if (
            (payoffStrategyDef.category === 'NEUTRAL' || payoffStrategyDef.category === 'OTHERS') &&
            i - position.entryBarIdx >= 14
          ) {
            exitReason = 'SIGNAL_EXIT';
          }
        }

        if (exitReason) {
          const exitFeeUSD =
            getFlatBrokerageUSD() * position.multiLegs.length +
            (req.commissionBps > 0 ? basisUSD * commFrac : 0);
          const totalFees = position.entryFeeUSD + exitFeeUSD;
          const slippagePenaltyUSD = basisUSD * slippageFrac * position.multiLegs.length * 0.5;
          const grossPnlUSD = markPnlUSD - slippagePenaltyUSD;
          const netPnlUSD = grossPnlUSD - totalFees;

          cashUSD += netPnlUSD;
          for (const ml of position.multiLegs) {
            if (ml.optionType === 'CE') ceTradesCount += 1;
            else peTradesCount += 1;
          }

          const unitExitPx = Number(
            Math.max(0.05, markGrossAbsNative / Math.max(1, position.qty)).toFixed(priceDecimals)
          );
          trades.push({
            id: tradeSeq++,
            entryTime: position.entryTime,
            exitTime: bar.time,
            side: payoffStrategyDef?.category === 'BEARISH' ? 'SHORT' : 'LONG',
            entryPrice: position.entryPrice,
            exitPrice: unitExitPx,
            quantity: position.qty,
            grossPnlUSD: Number(grossPnlUSD.toFixed(2)),
            feesUSD: Number(totalFees.toFixed(4)),
            netPnlUSD: Number(netPnlUSD.toFixed(2)),
            returnPct: Number(((netPnlUSD / Math.max(basisUSD, 1)) * 100).toFixed(2)),
            exitReason,
            contractSymbol: position.contractSymbol,
            optionType: position.optionType,
            strike: position.strike,
            lots: position.lots,
            underlyingEntryPrice: Number(position.underlyingEntryPrice.toFixed(priceDecimals)),
            underlyingExitPrice: Number(price.toFixed(priceDecimals)),
            ivPct: position.ivPct,
          });
          position = null;
        }
      } else {
        if (isOptionsMode && position.optionType && position.strike) {
          const elapsedDays = ((i - position.entryBarIdx) * tfSec) / 86400;
          daysLeft = Math.max(0.25, baseExpiryDays - elapsedDays);
          const optBar = getOptionPremiumOHLC(
            bar,
            position.strike,
            position.optionType,
            daysLeft,
            position.entrySigma
          );
          curClose = optBar.close;
          curHigh = optBar.high;
          curLow = optBar.low;
        }

        position.highestSinceEntry = Math.max(position.highestSinceEntry, curHigh);
        position.lowestSinceEntry = Math.min(position.lowestSinceEntry, curLow);

        let exitReason: BacktestTrade['exitReason'] | null = null;
        let exitPrice = curClose;

        // Option premiums fluctuate ~5-12x spot move %, so scale SL/TP cleanly for options while keeping spot unchanged
        const slMult = isOptionsMode
          ? Math.min(0.65, Math.max(0.12, (req.stopLossPct * 12) / 100))
          : req.stopLossPct / 100;
        const tpMult = isOptionsMode
          ? Math.min(2.5, Math.max(0.25, (req.takeProfitPct * 14) / 100))
          : req.takeProfitPct / 100;
        const trailMult = isOptionsMode
          ? Math.min(0.45, Math.max(0.08, (req.trailingStopPct * 12) / 100))
          : req.trailingStopPct / 100;

        if (position.side === 'LONG') {
          const stopPrice = position.entryPrice * (1 - slMult);
          const targetPrice = position.entryPrice * (1 + tpMult);
          const trailPrice = position.highestSinceEntry * (1 - trailMult);

          if (curLow <= stopPrice) {
            exitReason = 'STOP_LOSS';
            exitPrice = stopPrice;
          } else if (curHigh >= targetPrice) {
            exitReason = 'TAKE_PROFIT';
            exitPrice = targetPrice;
          } else if (
            req.profitLockEnabled &&
            position.highestSinceEntry > position.entryPrice * (isOptionsMode ? 1.08 : 1.004) &&
            curLow <= trailPrice &&
            trailPrice > position.entryPrice
          ) {
            exitReason = 'TRAILING_LOCK';
            exitPrice = trailPrice;
          }
        } else {
          const stopPrice = position.entryPrice * (1 + slMult);
          const targetPrice = position.entryPrice * (1 - tpMult);
          const trailPrice = position.lowestSinceEntry * (1 + trailMult);

          if (curHigh >= stopPrice) {
            exitReason = 'STOP_LOSS';
            exitPrice = stopPrice;
          } else if (curLow <= targetPrice) {
            exitReason = 'TAKE_PROFIT';
            exitPrice = targetPrice;
          } else if (
            req.profitLockEnabled &&
            position.lowestSinceEntry < position.entryPrice * 0.996 &&
            curHigh >= trailPrice &&
            trailPrice < position.entryPrice
          ) {
            exitReason = 'TRAILING_LOCK';
            exitPrice = trailPrice;
          }
        }

        // Expiry roll or signal reversal exit
        if (!exitReason && isOptionsMode && daysLeft <= 0.3) {
          exitReason = 'SIGNAL_EXIT';
          exitPrice = curClose;
        }

        if (!exitReason && i > 25) {
          const revSig = evalSignalAt(i);
          if (isOptionsMode && position.optionType) {
            if (position.optionType === 'CE' && revSig === 'SHORT') exitReason = 'SIGNAL_EXIT';
            else if (position.optionType === 'PE' && revSig === 'LONG') exitReason = 'SIGNAL_EXIT';
          } else {
            if (position.side === 'LONG' && revSig === 'SHORT') exitReason = 'SIGNAL_EXIT';
            if (position.side === 'SHORT' && revSig === 'LONG') exitReason = 'SIGNAL_EXIT';
          }
          if (!exitReason && req.strategyType === 'RSI_MEAN_REVERSION' && rsi[i] !== null) {
            const r = rsi[i]!;
            if (position.optionType === 'CE' && r >= 68) exitReason = 'SIGNAL_EXIT';
            else if (position.optionType === 'PE' && r <= 32) exitReason = 'SIGNAL_EXIT';
            else if (!isOptionsMode && position.side === 'LONG' && r >= 68) exitReason = 'SIGNAL_EXIT';
            else if (!isOptionsMode && position.side === 'SHORT' && r <= 32) exitReason = 'SIGNAL_EXIT';
          }
        }

        // Close any open position on the final bar so ledger metrics are complete
        if (!exitReason && i === candles.length - 1) {
          exitReason = 'SIGNAL_EXIT';
          exitPrice = curClose;
        }

        if (exitReason) {
          const execExit = Math.max(
            price < 10 ? 0.0005 : 0.05,
            position.side === 'LONG' ? exitPrice * (1 - slippageFrac) : exitPrice * (1 + slippageFrac)
          );
          const exitValueUSD = toUSD(execExit * position.qty, instrument.nativeCurrency);
          const entryValueUSD = toUSD(position.entryPrice * position.qty, instrument.nativeCurrency);
          const grossPnlUSD =
            position.side === 'LONG' ? exitValueUSD - entryValueUSD : entryValueUSD - exitValueUSD;
          const exitFeeUSD =
            getFlatBrokerageUSD() + (req.commissionBps > 0 ? exitValueUSD * commFrac : 0);
          const totalFees = position.entryFeeUSD + exitFeeUSD;
          const netPnlUSD = grossPnlUSD - totalFees;

          cashUSD += netPnlUSD;
          if (position.optionType === 'CE') ceTradesCount += 1;
          else if (position.optionType === 'PE') peTradesCount += 1;

          trades.push({
            id: tradeSeq++,
            entryTime: position.entryTime,
            exitTime: bar.time,
            side: position.side,
            entryPrice: Number(position.entryPrice.toFixed(priceDecimals)),
            exitPrice: Number(execExit.toFixed(priceDecimals)),
            quantity: position.qty,
            grossPnlUSD: Number(grossPnlUSD.toFixed(2)),
            feesUSD: Number(totalFees.toFixed(4)),
            netPnlUSD: Number(netPnlUSD.toFixed(2)),
            returnPct: Number(((netPnlUSD / Math.max(entryValueUSD, 1)) * 100).toFixed(2)),
            exitReason,
            contractSymbol: position.contractSymbol,
            optionType: position.optionType,
            strike: position.strike,
            lots: position.lots,
            underlyingEntryPrice: Number(position.underlyingEntryPrice.toFixed(priceDecimals)),
            underlyingExitPrice: Number(price.toFixed(priceDecimals)),
            ivPct: position.ivPct,
          });
          position = null;
        }
      }
    }

    // Evaluate entry if flat
    if (!position && i >= 24 && i < candles.length - 1) {
      const signal = evalSignalAt(i);
      const shouldEnterMulti =
        isMultiLegMode &&
        payoffStrategyDef &&
        ((payoffStrategyDef.category === 'BULLISH' && signal === 'LONG') ||
          (payoffStrategyDef.category === 'BEARISH' && signal === 'SHORT') ||
          ((payoffStrategyDef.category === 'NEUTRAL' || payoffStrategyDef.category === 'OTHERS') &&
            (signal !== null || (i - 24) % 16 === 0)));

      if (shouldEnterMulti && payoffStrategyDef) {
        const atm = Number((Math.round(price / strikeStep) * strikeStep).toFixed(strikePrecision));
        const defaultOff =
          payoffStrategyDef.category === 'BEARISH'
            ? getStrikeOffsetSteps(strikeSelection, 'PE')
            : getStrikeOffsetSteps(strikeSelection, 'CE');
        const anchorStrike =
          fixedStrike ??
          Math.max(strikeStep, Number((atm + defaultOff * strikeStep).toFixed(strikePrecision)));
        const localVix = rollingVol[i];
        const entrySigma = localVix
          ? Math.max(0.06, Math.min(1.2, (localVix / 100) * 0.55 + baseIV * 0.45))
          : baseIV;

        let grossPremPerQty = 0;
        const multiLegs = payoffStrategyDef.legs.map((tpl) => {
          const legStrike = Math.max(
            strikeStep,
            Number((anchorStrike + tpl.strikeStepOffset * strikeStep).toFixed(strikePrecision))
          );
          const legDaysInit = tpl.expirySlot === 'NEXT' ? baseExpiryDays + 14 : baseExpiryDays;
          const prem = getOptionPremiumOHLC(
            bar,
            legStrike,
            tpl.optionType,
            legDaysInit,
            entrySigma
          ).close;
          grossPremPerQty += prem * tpl.ratio;
          return {
            side: tpl.side,
            optionType: tpl.optionType,
            strike: legStrike,
            ratio: tpl.ratio,
            expiryDaysInit: legDaysInit,
            entryPremium: prem,
          };
        });

        const unitBasis = Math.max(strikeStep * 0.25, grossPremPerQty);
        const allocUSD = Math.max(250, cashUSD * (req.positionSizePct / 100));
        const lotCostUSD = toUSD(unitBasis * lotSize, instrument.nativeCurrency);
        const requestedLots = Math.max(1, Math.min(50, Math.round(req.lotsPerTrade || 1)));
        const maxAffordableLots = Math.max(1, Math.floor(allocUSD / Math.max(lotCostUSD, 1)));
        const lots = req.lotsPerTrade ? Math.min(requestedLots, maxAffordableLots) : maxAffordableLots;
        const qty = lots * lotSize;
        const entryNotionalUSD = Math.max(200, lotCostUSD * lots);
        const entryFeeUSD =
          getFlatBrokerageUSD() * multiLegs.length +
          (req.commissionBps > 0 ? entryNotionalUSD * commFrac : 0);

        position = {
          side: payoffStrategyDef.category === 'BEARISH' ? 'SHORT' : 'LONG',
          entryPrice: Number((grossPremPerQty).toFixed(priceDecimals)),
          entryTime: bar.time,
          qty,
          lots,
          highestSinceEntry: 0,
          lowestSinceEntry: 0,
          entryFeeUSD,
          optionType: payoffStrategyDef.category === 'BEARISH' ? 'PE' : 'CE',
          strike: anchorStrike,
          contractSymbol: `${baseSym} ${payoffStrategyDef.name} (${anchorStrike})`,
          underlyingEntryPrice: price,
          entryBarIdx: i,
          entrySigma,
          ivPct: Number((entrySigma * 100).toFixed(1)),
          multiLegs,
          entryNotionalUSD,
        };
      } else if (signal) {
        if (isOptionsMode) {
          const desiredOpt: 'CE' | 'PE' = signal === 'LONG' ? 'CE' : 'PE';
          const allowed =
            tradeMode === 'OPTIONS_AUTO_CE_PE' ||
            (tradeMode === 'OPTIONS_CE_ONLY' && desiredOpt === 'CE') ||
            (tradeMode === 'OPTIONS_PE_ONLY' && desiredOpt === 'PE');

          if (allowed) {
            const atm = Number((Math.round(price / strikeStep) * strikeStep).toFixed(strikePrecision));
            const stepOffset = getStrikeOffsetSteps(strikeSelection, desiredOpt);
            const strike =
              fixedStrike ??
              Math.max(
                strikeStep,
                Number((atm + stepOffset * strikeStep).toFixed(strikePrecision))
              );
            const localVix = rollingVol[i];
            const entrySigma = localVix
              ? Math.max(0.06, Math.min(1.2, (localVix / 100) * 0.55 + baseIV * 0.45))
              : baseIV;
            const optEntry = getOptionPremiumOHLC(bar, strike, desiredOpt, baseExpiryDays, entrySigma);
            const execEntry = Number((optEntry.close * (1 + slippageFrac)).toFixed(priceDecimals));
            const allocUSD = Math.max(250, cashUSD * (req.positionSizePct / 100));
            const lotCostUSD = toUSD(execEntry * lotSize, instrument.nativeCurrency);
            const requestedLots = Math.max(1, Math.min(50, Math.round(req.lotsPerTrade || 1)));
            const maxAffordableLots = Math.max(1, Math.floor(allocUSD / Math.max(lotCostUSD, 1)));
            const lots = req.lotsPerTrade ? Math.min(requestedLots, maxAffordableLots) : maxAffordableLots;
            const qty = lots * lotSize;
            const entryValueUSD = lotCostUSD * lots;
            const entryFeeUSD =
              getFlatBrokerageUSD() + (req.commissionBps > 0 ? entryValueUSD * commFrac : 0);

            position = {
              side: 'LONG',
              entryPrice: execEntry,
              entryTime: bar.time,
              qty,
              lots,
              highestSinceEntry: optEntry.high,
              lowestSinceEntry: optEntry.low,
              entryFeeUSD,
              optionType: desiredOpt,
              strike,
              contractSymbol: `${baseSym} ${strike} ${desiredOpt}`,
              underlyingEntryPrice: price,
              entryBarIdx: i,
              entrySigma,
              ivPct: Number((entrySigma * 100).toFixed(1)),
            };
          }
        } else {
          const execEntry =
            signal === 'LONG' ? price * (1 + slippageFrac) : price * (1 - slippageFrac);
          const allocUSD = Math.max(100, cashUSD * (req.positionSizePct / 100));
          const unitPriceUSD = toUSD(execEntry, instrument.nativeCurrency);
          const qty = Math.max(1, Math.floor(allocUSD / Math.max(unitPriceUSD, 0.01)));
          const entryValueUSD = unitPriceUSD * qty;
          const entryFeeUSD =
            getFlatBrokerageUSD() + (req.commissionBps > 0 ? entryValueUSD * commFrac : 0);
          position = {
            side: signal,
            entryPrice: execEntry,
            entryTime: bar.time,
            qty,
            lots: Math.max(1, Math.round(qty / lotSize)),
            highestSinceEntry: bar.high,
            lowestSinceEntry: bar.low,
            entryFeeUSD,
            underlyingEntryPrice: price,
            entryBarIdx: i,
            entrySigma: baseIV,
          };
        }
      }
    }

    // Mark to market equity
    let openPnlUSD = 0;
    if (position) {
      if (position.multiLegs && position.multiLegs.length > 0) {
        const elapsedDays = ((i - position.entryBarIdx) * tfSec) / 86400;
        let markPnlNative = 0;
        for (const ml of position.multiLegs) {
          const legDaysLeft = Math.max(0.25, ml.expiryDaysInit - elapsedDays);
          const legPx = getOptionPremiumOHLC(
            bar,
            ml.strike,
            ml.optionType,
            legDaysLeft,
            position.entrySigma
          ).close;
          const sgn = ml.side === 'BUY' ? 1 : -1;
          markPnlNative += sgn * (legPx - ml.entryPremium) * ml.ratio * position.qty;
        }
        openPnlUSD = toUSD(markPnlNative, instrument.nativeCurrency);
      } else {
        let mtmPx = price;
        if (isOptionsMode && position.optionType && position.strike) {
          const elapsedDays = ((i - position.entryBarIdx) * tfSec) / 86400;
          const dLeft = Math.max(0.25, baseExpiryDays - elapsedDays);
          mtmPx = getOptionPremiumOHLC(
            bar,
            position.strike,
            position.optionType,
            dLeft,
            position.entrySigma
          ).close;
        }
        const currUSD = toUSD(mtmPx * position.qty, instrument.nativeCurrency);
        const entryUSD = toUSD(position.entryPrice * position.qty, instrument.nativeCurrency);
        openPnlUSD = position.side === 'LONG' ? currUSD - entryUSD : entryUSD - currUSD;
      }
    }
    const equityUSD = cashUSD + openPnlUSD;
    peakEquityUSD = Math.max(peakEquityUSD, equityUSD);
    const drawdownPct = peakEquityUSD > 0 ? ((peakEquityUSD - equityUSD) / peakEquityUSD) * 100 : 0;
    const benchmarkUSD = req.initialCapitalUSD * (price / baseBenchmarkPrice);

    equityCurve.push({
      time: bar.time,
      equityUSD: Number(equityUSD.toFixed(2)),
      drawdownPct: Number(drawdownPct.toFixed(2)),
      benchmarkUSD: Number(benchmarkUSD.toFixed(2)),
    });
  }

  const finalEquityUSD = equityCurve[equityCurve.length - 1]?.equityUSD ?? req.initialCapitalUSD;
  const netProfitUSD = finalEquityUSD - req.initialCapitalUSD;
  const netReturnPct = (netProfitUSD / req.initialCapitalUSD) * 100;
  const maxDrawdownPct = equityCurve.reduce((max, pt) => Math.max(max, pt.drawdownPct), 0);

  const winningTrades = trades.filter((t) => t.netPnlUSD > 0);
  const losingTrades = trades.filter((t) => t.netPnlUSD <= 0);
  const grossWin = winningTrades.reduce((s, t) => s + t.netPnlUSD, 0);
  const grossLoss = Math.abs(losingTrades.reduce((s, t) => s + t.netPnlUSD, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 4.5 : 1.0;
  const winRatePct = trades.length > 0 ? (winningTrades.length / trades.length) * 100 : 0;

  // Bar return stats for Sharpe & Sortino
  const barReturns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1].equityUSD;
    if (prev > 0) barReturns.push((equityCurve[i].equityUSD - prev) / prev);
  }
  const meanRet = barReturns.length > 0 ? barReturns.reduce((a, b) => a + b, 0) / barReturns.length : 0;
  const variance =
    barReturns.length > 1
      ? barReturns.reduce((s, r) => s + Math.pow(r - meanRet, 2), 0) / (barReturns.length - 1)
      : 0.0001;
  const stdDev = Math.sqrt(variance) || 0.0001;
  const downReturns = barReturns.filter((r) => r < 0);
  const downDev =
    downReturns.length > 0
      ? Math.sqrt(downReturns.reduce((s, r) => s + r * r, 0) / downReturns.length) || 0.0001
      : stdDev;
  const annFactor = Math.sqrt(252);
  const sharpeRatio = Number(((meanRet / stdDev) * annFactor).toFixed(2));
  const sortinoRatio = Number(((meanRet / downDev) * annFactor).toFixed(2));

  const spanYears = Math.max(
    0.1,
    ((candles[candles.length - 1]?.time ?? 1) - (candles[0]?.time ?? 0)) / (365 * 86400)
  );
  const cagrPct = Number(
    ((Math.pow(Math.max(finalEquityUSD, 1) / req.initialCapitalUSD, 1 / spanYears) - 1) * 100).toFixed(2)
  );
  const avgTradePnlUSD = trades.length > 0 ? netProfitUSD / trades.length : 0;

  return {
    request: {
      ...req,
      tradeMode,
      strikeSelection,
      selectedStrike: fixedStrike,
      expiryKind,
    },
    metrics: {
      finalEquityUSD: Number(finalEquityUSD.toFixed(2)),
      netProfitUSD: Number(netProfitUSD.toFixed(2)),
      netReturnPct: Number(netReturnPct.toFixed(2)),
      cagrPct: Math.min(999, Math.max(-99, cagrPct)),
      sharpeRatio: Math.max(-5, Math.min(8, sharpeRatio)),
      sortinoRatio: Math.max(-5, Math.min(12, sortinoRatio)),
      profitFactor: Number(Math.min(25, profitFactor).toFixed(2)),
      winRatePct: Number(winRatePct.toFixed(1)),
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      totalTrades: trades.length,
      winningTrades: winningTrades.length,
      losingTrades: losingTrades.length,
      avgTradePnlUSD: Number(avgTradePnlUSD.toFixed(2)),
      expectancyUSD: Number(avgTradePnlUSD.toFixed(2)),
    },
    tradeModeSummary: {
      tradeMode,
      isOptions: isOptionsMode,
      ceTrades: ceTradesCount,
      peTrades: peTradesCount,
      strikeSelection,
      selectedStrike: fixedStrike,
      expiryKind,
      lotSize,
      optionPayoffStrategy: payoffStrategyDef?.id ?? null,
      dataSource: usedLiveHistory ? 'LIVE_EXCHANGE_HISTORY' : 'MODEL_SIMULATED',
    },
    equityCurve,
    trades,
    candles,
  };
}

export function normCDF(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

export function normPDF(x: number): number {
  return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * x * x);
}

export function solveImpliedVolatility(
  S: number,
  K: number,
  T: number,
  marketPrice: number,
  isCall: boolean,
  r = 0.065,
  fallbackSigma = 0.2
): number {
  if (!(S > 0 && K > 0 && T > 0 && marketPrice > 0)) return fallbackSigma;
  const df = Math.exp(-r * T);
  const intrinsic = Math.max(0, isCall ? S - K * df : K * df - S);
  if (marketPrice <= intrinsic + 1e-4) return fallbackSigma;

  let lo = 0.03;
  let hi = 2.5;
  for (let i = 0; i < 28; i++) {
    const mid = 0.5 * (lo + hi);
    const sqrtT = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r + 0.5 * mid * mid) * T) / (mid * sqrtT);
    const d2 = d1 - mid * sqrtT;
    const theo = isCall
      ? S * normCDF(d1) - K * df * normCDF(d2)
      : K * df * normCDF(-d2) - S * normCDF(-d1);
    if (theo > marketPrice) hi = mid;
    else lo = mid;
  }
  return Math.max(0.04, Math.min(2.0, 0.5 * (lo + hi)));
}

export function computeBlackScholesGreeks(
  S: number,
  K: number,
  T: number,
  sigma: number,
  isCall: boolean,
  r = 0.065
): { delta: number; gamma: number; theta: number; vega: number; ivPct: number } {
  const safeT = Math.max(T, 1 / 365);
  const safeSig = Math.max(sigma, 0.04);
  const sqrtT = Math.sqrt(safeT);
  const d1 = (Math.log(Math.max(S, 0.01) / Math.max(K, 0.01)) + (r + 0.5 * safeSig * safeSig) * safeT) / (safeSig * sqrtT);
  const d2 = d1 - safeSig * sqrtT;
  const delta = isCall ? normCDF(d1) : normCDF(d1) - 1;
  const gamma = normPDF(d1) / (S * safeSig * sqrtT);
  const vega = (S * normPDF(d1) * sqrtT) / 100;
  const theta = isCall
    ? (-((S * normPDF(d1) * safeSig) / (2 * sqrtT)) - r * K * Math.exp(-r * safeT) * normCDF(d2)) / 365
    : (-((S * normPDF(d1) * safeSig) / (2 * sqrtT)) + r * K * Math.exp(-r * safeT) * normCDF(-d2)) / 365;
  return {
    delta: Number(delta.toFixed(2)),
    gamma: Number(gamma.toFixed(4)),
    theta: Number(theta.toFixed(2)),
    vega: Number(vega.toFixed(2)),
    ivPct: Number((safeSig * 100).toFixed(1)),
  };
}

export function computeBlackScholesPrice(
  S: number,
  K: number,
  T: number,
  sigma: number,
  isCall: boolean,
  r = 0.065
): number {
  const safeS = Math.max(S, 0.0001);
  const safeK = Math.max(K, 0.0001);
  const safeT = Math.max(T, 1 / 365);
  const safeSig = Math.max(sigma, 0.04);
  const sqrtT = Math.sqrt(safeT);
  const d1 = (Math.log(safeS / safeK) + (r + 0.5 * safeSig * safeSig) * safeT) / (safeSig * sqrtT);
  const d2 = d1 - safeSig * sqrtT;
  const df = Math.exp(-r * safeT);
  const theo = isCall
    ? safeS * normCDF(d1) - safeK * df * normCDF(d2)
    : safeK * df * normCDF(-d2) - safeS * normCDF(-d1);
  const minPremium = safeS < 10 ? 0.0005 : safeS < 150 ? 0.005 : 0.05;
  return Math.max(minPremium, theo);
}

const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// Official Indian exchange trading holidays (YYYY-MM-DD) synced from shared marketCalendar
const NSE_BSE_HOLIDAYS = getExchangeHolidaySet('NSE', BASE_EXCHANGE_HOLIDAYS);

function toIsoDateUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function formatExpiryLabelDate(d: Date): string {
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTH_SHORT[d.getUTCMonth()];
  const yr = d.getUTCFullYear();
  return `${day} ${mon} ${yr}`;
}

function getZonedMidnightUTC(timeZone: string, now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === 'year')?.value ?? now.getUTCFullYear());
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? now.getUTCMonth() + 1) - 1;
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? now.getUTCDate());
  return new Date(Date.UTC(y, m, d));
}

function shiftIfHoliday(dateUtc: Date, holidays: Set<string>): { date: Date; shifted: boolean } {
  const cur = new Date(dateUtc.getTime());
  let shifted = false;
  while (cur.getUTCDay() === 0 || cur.getUTCDay() === 6 || holidays.has(toIsoDateUTC(cur))) {
    cur.setUTCDate(cur.getUTCDate() - 1);
    shifted = true;
  }
  return { date: cur, shifted };
}

function getLastWeekdayOfMonth(
  year: number,
  month0: number,
  targetWeekday: number,
  holidays: Set<string>
): { date: Date; shifted: boolean } {
  const d = new Date(Date.UTC(year, month0 + 1, 0));
  while (d.getUTCDay() !== targetWeekday) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return shiftIfHoliday(d, holidays);
}

function buildMonthlySeries(
  todayUtc: Date,
  targetWeekday: number,
  holidays: Set<string>,
  count: number,
  ruleLabel: string
): ExpirySeries[] {
  const results: ExpirySeries[] = [];
  let y = todayUtc.getUTCFullYear();
  let m = todayUtc.getUTCMonth();

  for (let i = 0; i < count + 2 && results.length < count; i++) {
    const { date, shifted } = getLastWeekdayOfMonth(y, m, targetWeekday, holidays);
    const days = Math.round((date.getTime() - todayUtc.getTime()) / 86400000);
    if (days >= 0) {
      const value = formatExpiryLabelDate(date);
      const tag = shifted ? 'Monthly · Holiday Adj' : 'Monthly';
      results.push({
        label: `${value} (${tag})`,
        value,
        days: Math.max(1, days),
        kind: 'MONTHLY',
        exchangeDayRule: ruleLabel,
      });
    }
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return results;
}

export function getInstrumentExpiries(
  instrument: MarketInstrument,
  now = new Date()
): ExpirySeries[] {
  const sym = instrument.symbol.toUpperCase();
  const ex = instrument.exchange.toUpperCase();

  // Indian NSE-CDS Currency Derivatives (Friday Weekly + 2 working days prior to last working day Monthly)
  if (ex === 'NSE-CDS' || ex === 'NSECDS') {
    const todayIST = getZonedMidnightUTC('Asia/Kolkata', now);
    const collected: Array<{ ts: number; series: ExpirySeries }> = [];
    const seen = new Set<string>();
    const cur = new Date(todayIST.getTime());

    for (let step = 0; step < 36 && collected.length < 4; step++) {
      if (cur.getUTCDay() === 5) {
        const { date, shifted } = shiftIfHoliday(cur, NSE_BSE_HOLIDAYS);
        const days = Math.round((date.getTime() - todayIST.getTime()) / 86400000);
        const val = formatExpiryLabelDate(date);
        if (days >= 0 && !seen.has(val)) {
          seen.add(val);
          collected.push({
            ts: date.getTime(),
            series: {
              label: `${val} (${shifted ? 'Weekly FX · Holiday Adj' : 'Weekly FX'})`,
              value: val,
              days: Math.max(1, days),
              kind: 'WEEKLY',
              exchangeDayRule: 'NSE-CDS Currency Cycle · Fri Weekly & T-2 Monthly',
            },
          });
        }
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    // Add Monthly Currency Expiries (2 working days prior to last working day of month)
    const monthlyFxDates = [
      { iso: '2026-12-29', tag: 'Monthly Currency' },
      { iso: '2027-01-27', tag: 'Next Monthly Currency' },
      { iso: '2027-02-24', tag: 'Far Monthly Currency' },
    ];
    for (const item of monthlyFxDates) {
      const d = new Date(`${item.iso}T00:00:00Z`);
      const days = Math.round((d.getTime() - todayIST.getTime()) / 86400000);
      const val = formatExpiryLabelDate(d);
      if (days >= 0 && !seen.has(val)) {
        seen.add(val);
        collected.push({
          ts: d.getTime(),
          series: {
            label: `${val} (${item.tag})`,
            value: val,
            days: Math.max(1, days),
            kind: 'MONTHLY',
            exchangeDayRule: 'NSE-CDS Currency Cycle · Fri Weekly & T-2 Monthly',
          },
        });
      }
    }
    return collected.sort((a, b) => a.ts - b.ts).map((x) => x.series);
  }

  // Indian NSE / BSE / NFO / MCX Derivatives
  if (ex === 'NSE' || ex === 'NFO' || ex === 'BSE' || ex === 'MCX') {
    const todayIST = getZonedMidnightUTC('Asia/Kolkata', now);

    // MCX Commodities (Precious Metals, Energy, Base Metals)
    if (ex === 'MCX') {
      const isEnergyOrMetal =
        sym.includes('CRUDE') || sym.includes('NATGAS') || sym.includes('COPPER');
      const mcxDates: Array<{ iso: string; tag: string; kind: ExpirySeries['kind'] }> =
        isEnergyOrMetal
          ? [
              { iso: '2026-12-16', tag: 'Dec Commodity Options', kind: 'MONTHLY' },
              { iso: '2026-12-18', tag: 'Dec Energy Futures', kind: 'MONTHLY' },
              { iso: '2026-12-31', tag: 'Dec Metals Futures', kind: 'MONTHLY' },
              { iso: '2027-01-19', tag: 'Jan Energy Series', kind: 'MONTHLY' },
              { iso: '2027-01-29', tag: 'Jan Metals Futures', kind: 'MONTHLY' },
            ]
          : [
              { iso: '2026-12-04', tag: 'Monthly Futures', kind: 'MONTHLY' },
              { iso: '2026-12-24', tag: 'Dec Commodity Options', kind: 'MONTHLY' },
              { iso: '2027-01-27', tag: 'Jan Commodity Options', kind: 'MONTHLY' },
              { iso: '2027-02-05', tag: 'Bi-Monthly Futures', kind: 'QUARTERLY' },
            ];
      return mcxDates
        .map((item) => {
          const d = new Date(`${item.iso}T00:00:00Z`);
          const rawDays = Math.round((d.getTime() - todayIST.getTime()) / 86400000);
          const val = formatExpiryLabelDate(d);
          return {
            rawDays,
            series: {
              label: `${val} (${item.tag})`,
              value: val,
              days: Math.max(1, rawDays),
              kind: item.kind,
              exchangeDayRule: 'MCX Monthly Commodity Cycle',
            },
          };
        })
        .filter((x) => x.rawDays >= 0)
        .map((x) => x.series);
    }

    const isBSE = ex === 'BSE';
    const targetWeekday = isBSE ? 4 : 2; // BSE = Thursday (4), NSE = Tuesday (2)
    const ruleBase = isBSE ? 'BSE Thursday Cycle' : 'NSE Tuesday Cycle';
    const supportsWeekly = sym === 'NIFTY50' || sym === 'SENSEX';

    if (!supportsWeekly) {
      // SEBI rule: BANKNIFTY, FINNIFTY, MIDCPNIFTY, BANKEX, Futures & All Stocks are Monthly only
      return buildMonthlySeries(
        todayIST,
        targetWeekday,
        NSE_BSE_HOLIDAYS,
        3,
        `${ruleBase} · Monthly Only`
      );
    }

    // Weekly + Monthly combined series for NIFTY50 (Tue) and SENSEX (Thu)
    const monthlyDates = buildMonthlySeries(
      todayIST,
      targetWeekday,
      NSE_BSE_HOLIDAYS,
      3,
      `${ruleBase} · Weekly & Monthly`
    );
    const monthlyMap = new Map(monthlyDates.map((m) => [m.value, m]));
    const weeklyList: ExpirySeries[] = [];
    const seen = new Set<string>();
    const cursor = new Date(todayIST.getTime());

    for (let step = 0; step < 50 && weeklyList.length < 6; step++) {
      if (cursor.getUTCDay() === targetWeekday) {
        const { date, shifted } = shiftIfHoliday(cursor, NSE_BSE_HOLIDAYS);
        const days = Math.round((date.getTime() - todayIST.getTime()) / 86400000);
        const val = formatExpiryLabelDate(date);
        if (days >= 0 && !seen.has(val)) {
          seen.add(val);
          const isMonthly = monthlyMap.has(val);
          const tag = isMonthly
            ? shifted
              ? 'Monthly · Holiday Adj'
              : 'Monthly'
            : shifted
            ? 'Weekly · Holiday Adj'
            : 'Weekly';
          weeklyList.push({
            label: `${val} (${tag})`,
            value: val,
            days: Math.max(1, days),
            kind: isMonthly ? 'MONTHLY' : 'WEEKLY',
            exchangeDayRule: `${ruleBase} · Weekly & Monthly`,
          });
        }
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    // Append next month expiry if not already included
    for (const mItem of monthlyDates) {
      if (!seen.has(mItem.value)) {
        seen.add(mItem.value);
        weeklyList.push(mItem);
      }
    }
    return weeklyList;
  }

  return buildMonthlySeries(
    getZonedMidnightUTC('Asia/Kolkata', now),
    2,
    NSE_BSE_HOLIDAYS,
    3,
    'NSE Tuesday Cycle'
  );
}

export function getOptionStrikeStep(instrument: MarketInstrument): number {
  const sym = instrument.symbol.toUpperCase();
  const base = sym.replace(/_FUT$/, '');
  const S = instrument.price;

  // Indian Index Derivatives (NSE / BSE)
  if (base === 'NIFTY50' || base === 'NIFTY' || base === 'FINNIFTY') return 50;
  if (base === 'MIDCPNIFTY') return 25;
  if (base === 'BANKNIFTY' || base === 'SENSEX' || base === 'BANKEX') return 100;

  // Indian NSE F&O Stocks & Stock Futures
  if (base === 'RELIANCE' || base === 'HDFCBANK' || base === 'INFY' || base === 'SBIN') return 10;
  if (base === 'TCS' || base === 'ICICIBANK' || base === 'BHARTIARTL' || base === 'AXISBANK') return 20;
  if (base === 'KOTAKBANK') return 10;
  if (base === 'LT') return 50;
  if (base === 'ITC' || base === 'TATAMOTORS') return 5;

  // Currency Derivatives (NSE-CDS)
  if (base === 'USDINR' || base === 'EURINR' || base === 'GBPINR' || base === 'JPYINR') return 0.25;

  // MCX Commodity Derivatives
  if (base === 'MCXGOLD') return 500;
  if (base === 'MCXSILVER') return 1000;
  if (base === 'MCXCRUDEOIL') return 100;
  if (base === 'MCXNATGAS') return 5;
  if (base === 'MCXCOPPER') return 10;

  if (S < 10) return 0.1;
  if (S < 50) return 0.5;
  if (S < 150) return 1;
  if (S < 400) return 2.5;
  if (S < 1000) return 10;
  if (S < 3500) return 25;
  if (S < 10000) return 50;
  if (S < 30000) return 100;
  return 250;
}

export function generateOptionChain(
  instrument: MarketInstrument,
  expiry?: string,
  daysToExpiry?: number
): OptionChainSnapshot {
  const expiries = getInstrumentExpiries(instrument);
  const matchedSeries = (expiry ? expiries.find((e) => e.value === expiry) : undefined) || expiries[0];
  const resolvedExpiry = expiry || matchedSeries?.value || '08 DEC 2026';
  const resolvedDays = daysToExpiry ?? matchedSeries?.days ?? 2;

  const S = instrument.price;
  const r = 0.065;
  const T = Math.max(resolvedDays, 1) / 365;
  const baseIV = instrument.volatility;
  const step = getOptionStrikeStep(instrument);

  const strikePrecision = step < 0.02 ? 4 : step % 1 !== 0 ? 2 : 0;
  const roundStrike = (val: number) => Number(val.toFixed(strikePrecision));
  const atmStrike = roundStrike(Math.round(S / step) * step);
  const rows: OptionChainRow[] = [];
  const rand = seededRandom(hashSeed(`${instrument.symbol}-${resolvedExpiry}`));

  let totalCallOI = 0;
  let totalPutOI = 0;
  const minPremium = S < 10 ? 0.0005 : S < 150 && step <= 0.5 ? 0.005 : 0.05;
  const premiumDecimals = S < 10 ? 4 : S < 150 && step <= 0.5 ? 3 : 2;

  for (let offset = -10; offset <= 10; offset++) {
    const K = Math.max(step, roundStrike(atmStrike + offset * step));
    const moneyness = Math.abs(S - K) / S;
    const iv = baseIV + moneyness * 0.28 + (offset < 0 ? 0.015 : 0);
    const sqrtT = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r + 0.5 * iv * iv) * T) / (iv * sqrtT);
    const d2 = d1 - iv * sqrtT;

    const callPrice = Math.max(minPremium, S * normCDF(d1) - K * Math.exp(-r * T) * normCDF(d2));
    const putPrice = Math.max(minPremium, K * Math.exp(-r * T) * normCDF(-d2) - S * normCDF(-d1));

    const callDelta = normCDF(d1);
    const putDelta = callDelta - 1;
    const gamma = normPDF(d1) / (S * iv * sqrtT);
    const vega = (S * normPDF(d1) * sqrtT) / 100;
    const callTheta = (-((S * normPDF(d1) * iv) / (2 * sqrtT)) - r * K * Math.exp(-r * T) * normCDF(d2)) / 365;
    const putTheta = (-((S * normPDF(d1) * iv) / (2 * sqrtT)) + r * K * Math.exp(-r * T) * normCDF(-d2)) / 365;

    const distWeight = Math.exp(-Math.pow(offset / 4.2, 2));
    const callOI = Math.round((120000 + rand() * 380000) * (offset >= 0 ? 1.25 : 0.75) * distWeight);
    const putOI = Math.round((120000 + rand() * 380000) * (offset <= 0 ? 1.3 : 0.7) * distWeight);
    totalCallOI += callOI;
    totalPutOI += putOI;

    const spreadCall = Math.max(minPremium, callPrice * 0.008);
    const spreadPut = Math.max(minPremium, putPrice * 0.008);
    const decimals = premiumDecimals;

    rows.push({
      strike: K,
      isATM: offset === 0,
      call: {
        contractSymbol: `${instrument.symbol}_${K}_CE`,
        ltp: Number(callPrice.toFixed(decimals)),
        bid: Number(Math.max(minPremium, callPrice - spreadCall).toFixed(decimals)),
        ask: Number((callPrice + spreadCall).toFixed(decimals)),
        iv: Number((iv * 100).toFixed(1)),
        oi: callOI,
        oiChange: Math.round((rand() - 0.35) * callOI * 0.14),
        volume: Math.round(callOI * (0.4 + rand() * 1.1)),
        delta: Number(callDelta.toFixed(2)),
        gamma: Number(gamma.toFixed(4)),
        theta: Number(callTheta.toFixed(2)),
        vega: Number(vega.toFixed(2)),
      },
      put: {
        contractSymbol: `${instrument.symbol}_${K}_PE`,
        ltp: Number(putPrice.toFixed(decimals)),
        bid: Number(Math.max(minPremium, putPrice - spreadPut).toFixed(decimals)),
        ask: Number((putPrice + spreadPut).toFixed(decimals)),
        iv: Number(((iv + 0.008) * 100).toFixed(1)),
        oi: putOI,
        oiChange: Math.round((rand() - 0.32) * putOI * 0.14),
        volume: Math.round(putOI * (0.4 + rand() * 1.1)),
        delta: Number(putDelta.toFixed(2)),
        gamma: Number(gamma.toFixed(4)),
        theta: Number(putTheta.toFixed(2)),
        vega: Number(vega.toFixed(2)),
      },
    });
  }

  // Max pain approximation: strike minimizing total option buyer payout
  let minPain = Infinity;
  let maxPain = atmStrike;
  for (const cand of rows) {
    let pain = 0;
    for (const rRow of rows) {
      if (cand.strike > rRow.strike) pain += (cand.strike - rRow.strike) * rRow.call.oi;
      if (cand.strike < rRow.strike) pain += (rRow.strike - cand.strike) * rRow.put.oi;
    }
    if (pain < minPain) {
      minPain = pain;
      maxPain = cand.strike;
    }
  }

  const futuresDecimals = S < 10 ? 4 : 2;
  const futuresPrice = Number((S * Math.exp(r * T)).toFixed(futuresDecimals));
  return {
    underlying: instrument.symbol,
    spotPrice: S,
    futuresPrice,
    basis: Number((futuresPrice - S).toFixed(futuresDecimals)),
    expiry: resolvedExpiry,
    daysToExpiry: resolvedDays,
    strikeStep: step,
    exchangeDayRule: matchedSeries?.exchangeDayRule,
    pcr: Number((totalPutOI / Math.max(totalCallOI, 1)).toFixed(2)),
    maxPain,
    atmIV: rows.find((r) => r.isATM)?.call.iv ?? Number((baseIV * 100).toFixed(1)),
    rows,
  };
}
