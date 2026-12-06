import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  angelOneSessionLogin,
  buildZerodhaLoginUrl,
  exchangeZerodhaRequestToken,
  fetchAngelOnePortfolio,
  fetchZerodhaPortfolio,
  getNextIstMorningResetIso,
  logoutAngelOneSession,
  logoutZerodhaSession,
  mapInstrumentToBrokerOrder,
  placeAngelOneOrder,
  placeZerodhaOrder,
  resolveBrokerCode,
  searchAngelOneScripToken,
  type StoredVaultCredentials,
} from './server/brokerService';
import { getLiveFiiDiiData } from './server/fiiDiiService';
import {
  getInstitutionalDeepSnapshot,
  getUnderlyingSupplyDemandDetail,
} from './server/institutionalDeepService';
import { getLiveIpoDetail, getLiveIpoFeed } from './server/ipoService';
import { getLiquidityConvergenceSnapshot } from './server/liquidityService';
import { generateAiTradeScan } from './server/aiTradeService';
import {
  getLiveSebiRulesSnapshot,
  startSebiAutoSyncScheduler,
} from './server/sebiAutoSyncService';
import {
  BASE_EXCHANGE_HOLIDAYS,
  EXCHANGE_SCHEDULES,
  getExchangeSessionStatus,
} from './src/shared/marketCalendar';
import {
  computeBlackScholesGreeks,
  computeBlackScholesPrice,
  CURRENCIES,
  formatExpiryLabelDate,
  generateHistoricalCandles,
  generateOptionChain,
  getBaseUnderlyingSymbol,
  getFlatBrokerageUSD,
  getFuturesSymbol,
  getInstrumentExpiries,
  getOptionStrikeStep,
  INITIAL_INSTRUMENTS,
  isExchangeOpen,
  isNonTradableSpotIndex,
  runBacktestSimulation,
  solveImpliedVolatility,
  toUSD,
} from './src/shared/quantEngine';
import {
  evaluateSebiOrderCompliance,
  MAIN_BENCHMARK_INDICES_META,
  SEBI_RULES_CATALOG,
} from './src/shared/sebiRules';
import { ALL_TIMEFRAMES } from './src/shared/types';
import type {
  AlertRule,
  AlgoStrategy,
  AlgoTradeRecord,
  AssetClass,
  BacktestRequest,
  BacktestStrikeSelection,
  BacktestTradeMode,
  BrokerageConnection,
  CandleBar,
  CloudSyncState,
  CurrencyCode,
  ExchangeHolidayEntry,
  ExecutionFill,
  ExpirySeries,
  GlobalMarketsCalendarSnapshot,
  MarketInstrument,
  MarketSentimentSnapshot,
  NewsArticle,
  OptionChainRow,
  OptionChainSnapshot,
  OptionPayoffStrategyId,
  PositionRecord,
  SentimentPlaybookItem,
  SentimentRegime,
  StrategyType,
  TaxSummaryReport,
  Timeframe,
  TriggeredNotification,
} from './src/shared/types';
import { OPTION_PAYOFF_STRATEGY_MAP } from './src/shared/optionStrategyDefs';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.meridian-data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

// Cryptographic runtime secrets (never hardcoded literals)
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const VAULT_KEY = process.env.VAULT_ENCRYPTION_KEY
  ? crypto.scryptSync(process.env.VAULT_ENCRYPTION_KEY, 'meridian-vault-salt-v1', 32)
  : crypto.randomBytes(32);

interface EncryptedBlob {
  iv: string;
  tag: string;
  ciphertext: string;
}

interface StoredBrokerageRecord extends BrokerageConnection {
  encryptedCredentials: EncryptedBlob;
}

const zerodhaOAuthStates = new Map<
  string,
  { connectionId: string; apiKey: string; apiSecret: string; expiresAt: number }
>();

function getAppBaseUrl(req: Request): string {
  const envUrl = String(process.env.APP_URL || '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto']
    ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
    : req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

interface SecurityRecord {
  passphraseHash: string | null;
  passphraseSalt: string | null;
  totpEnabled: boolean;
  totpSecretEncrypted: EncryptedBlob | null;
}

interface PersistedState {
  security: SecurityRecord;
  sync: CloudSyncState;
  strategies: AlgoStrategy[];
  algoTrades: AlgoTradeRecord[];
  fills: ExecutionFill[];
  positions: PositionRecord[];
  alerts: AlertRule[];
  notifications: TriggeredNotification[];
  brokerages: StoredBrokerageRecord[];
}

function encryptSecret(plaintext: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  };
}

function decryptSecret(blob: EncryptedBlob): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    VAULT_KEY,
    Buffer.from(blob.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(blob.tag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

// RFC 6238 TOTP (SHA-1, 30s step, 6 digits)
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function toBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function fromBase32(base32: string): Buffer {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTOTP(base32Secret: string, timeStepOffset = 0): string {
  const key = fromBase32(base32Secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function verifyTOTP(base32Secret: string, code: string): boolean {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTOTP(base32Secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(derived, 'hex'), Buffer.from(hash, 'hex'));
}

function signSessionToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(body).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof parsed.exp === 'number' && parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function roundInstPrice(price: number): number {
  if (price < 10) return Number(price.toFixed(4));
  if (price < 200) return Number(price.toFixed(2));
  return Number(price.toFixed(2));
}

function computeZonesForTrade(
  side: 'LONG' | 'SHORT',
  entryPrice: number,
  slPct: number,
  tpPct: number
): {
  demandZone: { low: number; high: number };
  supplyZone: { low: number; high: number };
} {
  const slFrac = Math.max(0.0025, slPct / 100);
  const tpFrac = Math.max(0.005, tpPct / 100);
  if (side === 'LONG') {
    return {
      demandZone: {
        low: roundInstPrice(entryPrice * (1 - slFrac * 0.95)),
        high: roundInstPrice(entryPrice * (1 - slFrac * 0.15)),
      },
      supplyZone: {
        low: roundInstPrice(entryPrice * (1 + tpFrac * 0.72)),
        high: roundInstPrice(entryPrice * (1 + tpFrac * 1.1)),
      },
    };
  }
  return {
    supplyZone: {
      low: roundInstPrice(entryPrice * (1 + slFrac * 0.15)),
      high: roundInstPrice(entryPrice * (1 + slFrac * 0.95)),
    },
    demandZone: {
      low: roundInstPrice(entryPrice * (1 - tpFrac * 1.1)),
      high: roundInstPrice(entryPrice * (1 - tpFrac * 0.72)),
    },
  };
}

function buildSeedAlgoTrades(now: Date): AlgoTradeRecord[] {
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
  const findPx = (sym: string, fallback: number) =>
    INITIAL_INSTRUMENTS.find((i) => i.symbol === sym)?.price ?? fallback;

  const goldPx = findPx('MCXGOLD', 122561);
  const goldEntry = roundInstPrice(goldPx * 0.9965);
  const goldZones = computeZonesForTrade('LONG', goldEntry, 0.75, 2.4);

  const niftyPx = findPx('NIFTY_FUT', 26055.1);
  const niftyEntry = roundInstPrice(niftyPx * 0.9972);
  const niftyZones = computeZonesForTrade('LONG', niftyEntry, 0.6, 1.8);

  const bnfPx = findPx('BANKNIFTY_FUT', 64075.4);
  const bnfEntry = roundInstPrice(bnfPx * 1.0032);
  const bnfZones = computeZonesForTrade('SHORT', bnfEntry, 0.85, 2.2);

  const relPx = findPx('RELIANCE', 1377.5);
  const relEntry = roundInstPrice(relPx * 0.9945);
  const relZones = computeZonesForTrade('LONG', relEntry, 1.1, 2.9);

  const tcsPx = findPx('TCS', 2580);
  const tcsEntry = roundInstPrice(tcsPx * 1.009);
  const tcsSL = roundInstPrice(tcsEntry * (1 - 0.008));
  const tcsZones = computeZonesForTrade('LONG', tcsEntry, 0.8, 2.2);

  const niftyClosedEntry = roundInstPrice(niftyPx * 0.989);
  const niftyClosedExit = roundInstPrice(niftyClosedEntry * 1.0115);
  const niftyClosedZones = computeZonesForTrade('LONG', niftyClosedEntry, 0.6, 1.8);

  return [
    {
      id: 'TRD-90101',
      strategyId: 'strat-1',
      strategyName: 'MCX Gold Momentum Profit-Lock',
      symbol: 'MCXGOLD',
      assetClass: 'COMMODITIES',
      side: 'LONG',
      status: 'OPEN',
      quantity: 2,
      nativeCurrency: 'INR',
      entryTime: minsAgo(22),
      entryPrice: goldEntry,
      currentPrice: goldPx,
      exitTime: null,
      exitPrice: null,
      stopLossPrice: roundInstPrice(goldEntry * (1 - 0.0075)),
      takeProfitPrice: roundInstPrice(goldEntry * (1 + 0.024)),
      trailingStopPrice: roundInstPrice(goldEntry * (1 - 0.0045)),
      stopLossHit: false,
      exitReason: 'ONGOING',
      realizedPnlUSD: 0,
      unrealizedPnlUSD: Number(toUSD((goldPx - goldEntry) * 2, 'INR').toFixed(2)),
      unrealizedPnlPct: Number((((goldPx - goldEntry) / goldEntry) * 100).toFixed(2)),
      ...goldZones,
    },
    {
      id: 'TRD-90102',
      strategyId: 'strat-2',
      strategyName: 'NIFTY Futures EMA Cross Engine',
      symbol: 'NIFTY_FUT',
      assetClass: 'FNO',
      side: 'LONG',
      status: 'OPEN',
      quantity: 65,
      nativeCurrency: 'INR',
      entryTime: minsAgo(36),
      entryPrice: niftyEntry,
      currentPrice: niftyPx,
      exitTime: null,
      exitPrice: null,
      stopLossPrice: roundInstPrice(niftyEntry * (1 - 0.006)),
      takeProfitPrice: roundInstPrice(niftyEntry * (1 + 0.018)),
      trailingStopPrice: roundInstPrice(niftyEntry * (1 - 0.0035)),
      stopLossHit: false,
      exitReason: 'ONGOING',
      realizedPnlUSD: 0,
      unrealizedPnlUSD: Number(toUSD((niftyPx - niftyEntry) * 65, 'INR').toFixed(2)),
      unrealizedPnlPct: Number((((niftyPx - niftyEntry) / niftyEntry) * 100).toFixed(2)),
      ...niftyZones,
    },
    {
      id: 'TRD-90103',
      strategyId: 'strat-3',
      strategyName: 'BANKNIFTY Futures VWAP Alpha',
      symbol: 'BANKNIFTY_FUT',
      assetClass: 'FNO',
      side: 'SHORT',
      status: 'OPEN',
      quantity: 30,
      nativeCurrency: 'INR',
      entryTime: minsAgo(48),
      entryPrice: bnfEntry,
      currentPrice: bnfPx,
      exitTime: null,
      exitPrice: null,
      stopLossPrice: roundInstPrice(bnfEntry * (1 + 0.0085)),
      takeProfitPrice: roundInstPrice(bnfEntry * (1 - 0.022)),
      trailingStopPrice: roundInstPrice(bnfEntry * (1 + 0.005)),
      stopLossHit: false,
      exitReason: 'ONGOING',
      realizedPnlUSD: 0,
      unrealizedPnlUSD: Number(toUSD((bnfEntry - bnfPx) * 30, 'INR').toFixed(2)),
      unrealizedPnlPct: Number((((bnfEntry - bnfPx) / bnfEntry) * 100).toFixed(2)),
      ...bnfZones,
    },
    {
      id: 'TRD-90104',
      strategyId: 'strat-4',
      strategyName: 'RELIANCE Mean Reversion RSI',
      symbol: 'RELIANCE',
      assetClass: 'STOCKS',
      side: 'LONG',
      status: 'OPEN',
      quantity: 500,
      nativeCurrency: 'INR',
      entryTime: minsAgo(58),
      entryPrice: relEntry,
      currentPrice: relPx,
      exitTime: null,
      exitPrice: null,
      stopLossPrice: roundInstPrice(relEntry * (1 - 0.011)),
      takeProfitPrice: roundInstPrice(relEntry * (1 + 0.029)),
      trailingStopPrice: roundInstPrice(relEntry * (1 - 0.0065)),
      stopLossHit: false,
      exitReason: 'ONGOING',
      realizedPnlUSD: 0,
      unrealizedPnlUSD: Number(toUSD((relPx - relEntry) * 500, 'INR').toFixed(2)),
      unrealizedPnlPct: Number((((relPx - relEntry) / relEntry) * 100).toFixed(2)),
      ...relZones,
    },
    {
      id: 'TRD-90105',
      strategyId: 'strat-4',
      strategyName: 'TCS Intraday Demand Breakdown Guard',
      symbol: 'TCS',
      assetClass: 'STOCKS',
      side: 'LONG',
      status: 'CLOSED',
      quantity: 225,
      nativeCurrency: 'INR',
      entryTime: minsAgo(140),
      entryPrice: tcsEntry,
      currentPrice: tcsSL,
      exitTime: minsAgo(84),
      exitPrice: tcsSL,
      stopLossPrice: tcsSL,
      takeProfitPrice: roundInstPrice(tcsEntry * (1 + 0.022)),
      trailingStopPrice: tcsSL,
      stopLossHit: true,
      exitReason: 'STOP_LOSS_HIT',
      realizedPnlUSD: Number(
        (toUSD((tcsSL - tcsEntry) * 225, 'INR') - getFlatBrokerageUSD() * 2).toFixed(2)
      ),
      unrealizedPnlUSD: 0,
      unrealizedPnlPct: -0.8,
      ...tcsZones,
    },
    {
      id: 'TRD-90106',
      strategyId: 'strat-2',
      strategyName: 'NIFTY Futures EMA Cross Engine',
      symbol: 'NIFTY_FUT',
      assetClass: 'FNO',
      side: 'LONG',
      status: 'CLOSED',
      quantity: 65,
      nativeCurrency: 'INR',
      entryTime: minsAgo(210),
      entryPrice: niftyClosedEntry,
      currentPrice: niftyClosedExit,
      exitTime: minsAgo(115),
      exitPrice: niftyClosedExit,
      stopLossPrice: roundInstPrice(niftyClosedEntry * (1 - 0.006)),
      takeProfitPrice: niftyClosedExit,
      trailingStopPrice: roundInstPrice(niftyClosedExit * 0.997),
      stopLossHit: false,
      exitReason: 'TAKE_PROFIT',
      realizedPnlUSD: Number(
        (toUSD((niftyClosedExit - niftyClosedEntry) * 65, 'INR') - getFlatBrokerageUSD() * 2).toFixed(2)
      ),
      unrealizedPnlUSD: 0,
      unrealizedPnlPct: 1.15,
      ...niftyClosedZones,
    },
  ];
}

function createInitialState(): PersistedState {
  const now = new Date();
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

  return {
    security: {
      passphraseHash: null,
      passphraseSalt: null,
      totpEnabled: false,
      totpSecretEncrypted: null,
    },
    sync: {
      watchlist: [
        'NIFTY50',
        'BANKNIFTY',
        'FINNIFTY',
        'MIDCPNIFTY',
        'SENSEX',
        'BANKEX',
        'RELIANCE',
        'TCS',
        'HDFCBANK',
        'MCXGOLD',
        'MCXSILVER',
      ],
      currency: 'INR',
      theme: 'dark',
      layoutPreset: 'EXECUTION_DESK',
      visibleWidgets: {
        kpiStrip: true,
        strategyEngine: true,
        orderTicket: true,
        positionsPanel: true,
        executionTape: true,
      },
      lastSyncedAt: now.toISOString(),
    },
    strategies: [
      {
        id: 'strat-1',
        name: 'MCX Gold Momentum Profit-Lock',
        symbol: 'MCXGOLD',
        assetClass: 'COMMODITIES',
        strategyType: 'PROFIT_LOCK_TRAILING',
        timeframe: '15m',
        status: 'ACTIVE',
        positionSize: 2,
        stopLossPct: 0.75,
        takeProfitPct: 2.4,
        trailingStopPct: 0.45,
        profitLockEnabled: true,
        fastPeriod: 9,
        slowPeriod: 21,
        rsiPeriod: 14,
        tradesCount: 38,
        winRate: 76.3,
        realizedPnlUSD: 14820.5,
        lastSignal: 'BUY',
        lastSignalAt: minsAgo(6),
      },
      {
        id: 'strat-2',
        name: 'NIFTY Futures EMA Cross Engine',
        symbol: 'NIFTY_FUT',
        assetClass: 'FNO',
        strategyType: 'EMA_CROSSOVER',
        timeframe: '5m',
        status: 'ACTIVE',
        positionSize: 65,
        stopLossPct: 0.6,
        takeProfitPct: 1.8,
        trailingStopPct: 0.35,
        profitLockEnabled: true,
        fastPeriod: 9,
        slowPeriod: 21,
        rsiPeriod: 14,
        tradesCount: 54,
        winRate: 70.4,
        realizedPnlUSD: 9415.2,
        lastSignal: 'BUY',
        lastSignalAt: minsAgo(11),
      },
      {
        id: 'strat-3',
        name: 'BANKNIFTY Futures VWAP Alpha',
        symbol: 'BANKNIFTY_FUT',
        assetClass: 'FNO',
        strategyType: 'VWAP_MOMENTUM',
        timeframe: '15m',
        status: 'ACTIVE',
        positionSize: 30,
        stopLossPct: 0.85,
        takeProfitPct: 2.2,
        trailingStopPct: 0.5,
        profitLockEnabled: true,
        fastPeriod: 8,
        slowPeriod: 20,
        rsiPeriod: 14,
        tradesCount: 29,
        winRate: 72.4,
        realizedPnlUSD: 11240.0,
        lastSignal: 'HOLD',
        lastSignalAt: minsAgo(24),
      },
      {
        id: 'strat-4',
        name: 'RELIANCE Mean Reversion RSI',
        symbol: 'RELIANCE',
        assetClass: 'STOCKS',
        strategyType: 'RSI_MEAN_REVERSION',
        timeframe: '5m',
        status: 'ACTIVE',
        positionSize: 500,
        stopLossPct: 1.1,
        takeProfitPct: 2.9,
        trailingStopPct: 0.65,
        profitLockEnabled: true,
        fastPeriod: 9,
        slowPeriod: 21,
        rsiPeriod: 14,
        tradesCount: 41,
        winRate: 68.3,
        realizedPnlUSD: 8650.75,
        lastSignal: 'BUY',
        lastSignalAt: minsAgo(18),
      },
      {
        id: 'strat-5',
        name: 'MCX Silver Volatility Breakout',
        symbol: 'MCXSILVER',
        assetClass: 'COMMODITIES',
        strategyType: 'BOLLINGER_BREAKOUT',
        timeframe: '1H',
        status: 'PAUSED',
        positionSize: 2,
        stopLossPct: 1.2,
        takeProfitPct: 3.1,
        trailingStopPct: 0.7,
        profitLockEnabled: true,
        fastPeriod: 10,
        slowPeriod: 25,
        rsiPeriod: 14,
        tradesCount: 19,
        winRate: 63.2,
        realizedPnlUSD: 4120.4,
        lastSignal: 'HOLD',
        lastSignalAt: minsAgo(45),
      },
    ],
    algoTrades: buildSeedAlgoTrades(now),
    positions: [
      {
        symbol: 'MCXGOLD',
        assetClass: 'COMMODITIES',
        side: 'LONG',
        quantity: 2,
        avgEntryPrice: 121580.0,
        currentPrice: 122561.0,
        nativeCurrency: 'INR',
        unrealizedPnlUSD: 21.17,
        unrealizedPnlPct: 0.81,
        marginUsedUSD: 2650,
        strategyName: 'MCX Gold Momentum Profit-Lock',
      },
      {
        symbol: 'RELIANCE',
        assetClass: 'STOCKS',
        side: 'LONG',
        quantity: 500,
        avgEntryPrice: 1358.4,
        currentPrice: 1377.5,
        nativeCurrency: 'INR',
        unrealizedPnlUSD: 103.23,
        unrealizedPnlPct: 1.41,
        marginUsedUSD: 3720,
        strategyName: 'RELIANCE Mean Reversion RSI',
      },
      {
        symbol: 'NIFTY_FUT',
        assetClass: 'FNO',
        side: 'LONG',
        quantity: 65,
        avgEntryPrice: 25937.0,
        currentPrice: 26055.1,
        nativeCurrency: 'INR',
        unrealizedPnlUSD: 82.87,
        unrealizedPnlPct: 0.46,
        marginUsedUSD: 4400,
        strategyName: 'NIFTY 50 EMA Cross Engine',
      },
      {
        symbol: 'MCXSILVER',
        assetClass: 'COMMODITIES',
        side: 'LONG',
        quantity: 2,
        avgEntryPrice: 145820.0,
        currentPrice: 148700.0,
        nativeCurrency: 'INR',
        unrealizedPnlUSD: 62.26,
        unrealizedPnlPct: 1.98,
        marginUsedUSD: 3190,
        strategyName: 'MCX Silver Volatility Breakout',
      },
    ],
    fills: [
      {
        id: 'ORD-98412',
        timestamp: minsAgo(4),
        symbol: 'MCXGOLD',
        assetClass: 'COMMODITIES',
        side: 'BUY',
        orderType: 'ALGO_AUTO',
        quantity: 2,
        fillPrice: 123795.0,
        nativeCurrency: 'INR',
        usdValue: 2676.36,
        slippageBps: 0.8,
        feesUSD: getFlatBrokerageUSD(),
        realizedPnlUSD: 612.4,
        strategyId: 'strat-1',
        strategyName: 'MCX Gold Momentum Profit-Lock',
        latencyMs: 11,
        status: 'FILLED',
      },
      {
        id: 'ORD-98411',
        timestamp: minsAgo(9),
        symbol: 'NIFTY50',
        assetClass: 'INDICES',
        side: 'BUY',
        orderType: 'OPTION_CE',
        quantity: 65,
        fillPrice: 214.5,
        nativeCurrency: 'INR',
        usdValue: 150.45,
        slippageBps: 1.4,
        feesUSD: getFlatBrokerageUSD(),
        realizedPnlUSD: 488.2,
        strategyId: 'strat-2',
        strategyName: 'NIFTY 50 EMA Cross Engine',
        latencyMs: 14,
        status: 'FILLED',
      },
      {
        id: 'ORD-98410',
        timestamp: minsAgo(16),
        symbol: 'RELIANCE',
        assetClass: 'STOCKS',
        side: 'BUY',
        orderType: 'ALGO_AUTO',
        quantity: 500,
        fillPrice: 1384.3,
        nativeCurrency: 'INR',
        usdValue: 7481.89,
        slippageBps: 0.6,
        feesUSD: getFlatBrokerageUSD(),
        realizedPnlUSD: 945.0,
        strategyId: 'strat-4',
        strategyName: 'RELIANCE Mean Reversion RSI',
        latencyMs: 9,
        status: 'FILLED',
      },
      {
        id: 'ORD-98409',
        timestamp: minsAgo(28),
        symbol: 'BANKNIFTY_FUT',
        assetClass: 'FNO',
        side: 'SELL',
        orderType: 'ALGO_AUTO',
        quantity: 30,
        fillPrice: 64075.4,
        nativeCurrency: 'INR',
        usdValue: 20779.0,
        slippageBps: 0.5,
        feesUSD: getFlatBrokerageUSD(),
        realizedPnlUSD: 710.5,
        strategyId: 'strat-3',
        strategyName: 'BANKNIFTY Futures VWAP Alpha',
        latencyMs: 8,
        status: 'FILLED',
      },
      {
        id: 'ORD-98408',
        timestamp: minsAgo(42),
        symbol: 'TCS',
        assetClass: 'STOCKS',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: 225,
        fillPrice: 2568.9,
        nativeCurrency: 'INR',
        usdValue: 6248.0,
        slippageBps: 1.1,
        feesUSD: getFlatBrokerageUSD(),
        realizedPnlUSD: 325.8,
        strategyId: 'strat-4',
        strategyName: 'Manual Desk',
        latencyMs: 16,
        status: 'FILLED',
      },
      {
        id: 'ORD-98407',
        timestamp: minsAgo(64),
        symbol: 'HDFCBANK',
        assetClass: 'STOCKS',
        side: 'SELL',
        orderType: 'LIMIT',
        quantity: 650,
        fillPrice: 866.2,
        nativeCurrency: 'INR',
        usdValue: 6086.15,
        slippageBps: 0.4,
        feesUSD: getFlatBrokerageUSD(),
        realizedPnlUSD: 540.1,
        strategyId: 'strat-2',
        strategyName: 'Manual Desk',
        latencyMs: 12,
        status: 'FILLED',
      },
    ],
    alerts: [
      {
        id: 'alrt-1',
        symbol: 'MCXGOLD',
        condition: 'PRICE_ABOVE',
        threshold: 124000.0,
        active: true,
        triggeredAt: null,
        channel: 'IN_APP_AND_PUSH',
        createdAt: minsAgo(120),
      },
      {
        id: 'alrt-2',
        symbol: 'NIFTY50',
        condition: 'PRICE_ABOVE',
        threshold: 25950.0,
        active: true,
        triggeredAt: null,
        channel: 'IN_APP_AND_PUSH',
        createdAt: minsAgo(90),
      },
      {
        id: 'alrt-3',
        symbol: 'BANKNIFTY',
        condition: 'PRICE_ABOVE',
        threshold: 65000.0,
        active: true,
        triggeredAt: null,
        channel: 'IN_APP_ONLY',
        createdAt: minsAgo(60),
      },
    ],
    notifications: [
      {
        id: 'notif-1',
        title: (() => {
          const nseStatus = getExchangeSessionStatus('NSE', now, BASE_EXCHANGE_HOLIDAYS);
          return nseStatus.activeHoliday
            ? `India Holiday: ${nseStatus.activeHoliday.name}`
            : `Indian Markets ${nseStatus.isOpen ? 'Live' : 'Closed'} · Session Synced`;
        })(),
        message: (() => {
          const nseStatus = getExchangeSessionStatus('NSE', now, BASE_EXCHANGE_HOLIDAYS);
          return nseStatus.activeHoliday
            ? `NSE/BSE/NFO/NSE-CDS are closed today (${nseStatus.activeHoliday.name}). Daily regular hours: ${nseStatus.dailyHoursAMPM}.`
            : `NSE/BSE regular session: ${nseStatus.dailyHoursAMPM}. ${nseStatus.nextTransitionText}.`;
        })(),
        symbol: 'NIFTY50',
        severity: 'NOMINAL',
        timestamp: minsAgo(4),
        read: false,
      },
      {
        id: 'notif-2',
        title: 'NIFTY Option Call Breakout',
        message: 'NIFTY50 25800 CE OI expanded into weekly close; strategy booked +₹45,241 realized gain.',
        symbol: 'NIFTY50',
        severity: 'NOMINAL',
        timestamp: minsAgo(9),
        read: false,
      },
    ],
    brokerages: [],
  };
}

function loadPersistedState(): PersistedState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed && Array.isArray(parsed.strategies) && Array.isArray(parsed.fills)) {
        const validSymbols = new Set(INITIAL_INSTRUMENTS.map((i) => i.symbol));
        const defaults = createInitialState();
        let mutated = false;

        if (!parsed.sync || parsed.sync.currency !== 'INR') {
          mutated = true;
        }
        const origWatchlist = Array.isArray(parsed.sync?.watchlist) ? parsed.sync.watchlist : [];
        const cleanWatchlist = origWatchlist.filter((s) => validSymbols.has(s));
        if (cleanWatchlist.length !== origWatchlist.length || cleanWatchlist.length === 0) {
          mutated = true;
        }

        const rawStrategies = parsed.strategies.filter((s) => validSymbols.has(s.symbol));
        const cleanStrategies = rawStrategies.map((s) => {
          if (isNonTradableSpotIndex(s.symbol)) {
            mutated = true;
            const futSym = getFuturesSymbol(s.symbol);
            return {
              ...s,
              symbol: validSymbols.has(futSym) ? futSym : s.symbol,
              assetClass: 'FNO' as AssetClass,
            };
          }
          return s;
        });
        if (cleanStrategies.length !== parsed.strategies.length || cleanStrategies.length === 0) {
          mutated = true;
        }

        const origPositions = Array.isArray(parsed.positions) ? parsed.positions : [];
        const cleanPositions = origPositions
          .filter((p) => validSymbols.has(p.symbol))
          .map((p) => {
            if (isNonTradableSpotIndex(p.symbol)) {
              mutated = true;
              const futSym = getFuturesSymbol(p.symbol);
              return {
                ...p,
                symbol: validSymbols.has(futSym) ? futSym : p.symbol,
                assetClass: 'FNO' as AssetClass,
              };
            }
            return p;
          });
        if (cleanPositions.length !== origPositions.length || cleanPositions.length === 0) {
          mutated = true;
        }

        const seenFillIds = new Set<string>();
        const cleanFills = parsed.fills
          .filter((f) => {
            if (!validSymbols.has(f.symbol.split(' ')[0])) return false;
            if (!f.id || seenFillIds.has(f.id)) return false;
            seenFillIds.add(f.id);
            return true;
          })
          .map((f) => {
            const isOpt = f.orderType === 'OPTION_CE' || f.orderType === 'OPTION_PE' || f.symbol.includes(' ');
            if (!isOpt && isNonTradableSpotIndex(f.symbol)) {
              mutated = true;
              const futSym = getFuturesSymbol(f.symbol);
              return {
                ...f,
                symbol: validSymbols.has(futSym) ? futSym : f.symbol,
                assetClass: 'FNO' as AssetClass,
              };
            }
            return f;
          });
        if (cleanFills.length !== parsed.fills.length || cleanFills.length === 0) {
          mutated = true;
        }

        const origAlerts = Array.isArray(parsed.alerts) ? parsed.alerts : [];
        const cleanAlerts = origAlerts.filter((a) => validSymbols.has(a.symbol));
        if (cleanAlerts.length !== origAlerts.length || cleanAlerts.length === 0) {
          mutated = true;
        }

        const origNotifications = Array.isArray(parsed.notifications) ? parsed.notifications : [];
        const cleanNotifications = origNotifications.filter(
          (n) => (!n.symbol || validSymbols.has(n.symbol)) && !n.message.includes('+$488.20')
        );
        if (cleanNotifications.length !== origNotifications.length || cleanNotifications.length === 0) {
          mutated = true;
        }

        const origAlgoTrades = Array.isArray(parsed.algoTrades) ? parsed.algoTrades : [];
        const seenTradeIds = new Set<string>();
        const cleanAlgoTrades = origAlgoTrades
          .filter((t) => {
            if (!t?.id || !validSymbols.has(t.symbol) || seenTradeIds.has(t.id)) return false;
            seenTradeIds.add(t.id);
            return true;
          })
          .map((t) => {
            if (isNonTradableSpotIndex(t.symbol)) {
              mutated = true;
              const futSym = getFuturesSymbol(t.symbol);
              return {
                ...t,
                symbol: validSymbols.has(futSym) ? futSym : t.symbol,
                assetClass: 'FNO' as AssetClass,
              };
            }
            return t;
          });
        if (cleanAlgoTrades.length !== origAlgoTrades.length || cleanAlgoTrades.length === 0) {
          mutated = true;
        }

        if (mutated) {
          const migrated: PersistedState = {
            ...parsed,
            sync: {
              ...defaults.sync,
              ...(parsed.sync || {}),
              currency: 'INR',
              watchlist: cleanWatchlist.length > 0 ? cleanWatchlist : defaults.sync.watchlist,
            },
            strategies: cleanStrategies.length > 0 ? cleanStrategies : defaults.strategies,
            algoTrades: cleanAlgoTrades.length > 0 ? cleanAlgoTrades : defaults.algoTrades,
            positions: cleanPositions.length > 0 ? cleanPositions : defaults.positions,
            fills: cleanFills.length > 0 ? cleanFills : defaults.fills,
            alerts: cleanAlerts.length > 0 ? cleanAlerts : defaults.alerts,
            notifications:
              cleanNotifications.length > 0 ? cleanNotifications : defaults.notifications,
            brokerages: Array.isArray(parsed.brokerages) ? parsed.brokerages : [],
          };
          savePersistedState(migrated);
          return migrated;
        }
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read store, initializing clean state:', err);
  }
  const initial = createInitialState();
  savePersistedState(initial);
  return initial;
}

function savePersistedState(state: PersistedState): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = path.resolve(DATA_DIR, 'store.json.tmp');
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

const state = loadPersistedState();
const usedOrderIds = new Set<string>(state.fills.map((f) => f.id));
function nextUniqueOrderId(): string {
  let candidate = '';
  do {
    candidate = `ORD-${Math.floor(100000 + Math.random() * 899999)}`;
  } while (usedOrderIds.has(candidate));
  usedOrderIds.add(candidate);
  return candidate;
}
const usedTradeIds = new Set<string>(state.algoTrades.map((t) => t.id));
function nextUniqueTradeId(): string {
  let candidate = '';
  do {
    candidate = `TRD-${Math.floor(100000 + Math.random() * 899999)}`;
  } while (usedTradeIds.has(candidate));
  usedTradeIds.add(candidate);
  return candidate;
}
const instruments: MarketInstrument[] = INITIAL_INSTRUMENTS.map((item) => ({ ...item }));

const YAHOO_TICKERS: Record<string, string> = {
  NIFTY50: '^NSEI',
  BANKNIFTY: '^NSEBANK',
  FINNIFTY: 'NIFTY_FIN_SERVICE.NS',
  MIDCPNIFTY: 'NIFTY_MID_SELECT.NS',
  SENSEX: '^BSESN',
  BANKEX: 'BSE-BANK.BO',
  RELIANCE: 'RELIANCE.NS',
  TCS: 'TCS.NS',
  HDFCBANK: 'HDFCBANK.NS',
  INFY: 'INFY.NS',
  ICICIBANK: 'ICICIBANK.NS',
  SBIN: 'SBIN.NS',
  BHARTIARTL: 'BHARTIARTL.NS',
  AXISBANK: 'AXISBANK.NS',
  KOTAKBANK: 'KOTAKBANK.NS',
  LT: 'LT.NS',
  ITC: 'ITC.NS',
  TATAMOTORS: 'TMPV.NS',
  // Currency Derivatives (NSE-CDS INR pairs)
  USDINR: 'USDINR=X',
  EURINR: 'EURINR=X',
  GBPINR: 'GBPINR=X',
  JPYINR: 'JPYINR=X',
  USDINR_FUT: 'USDINR=X',
  EURINR_FUT: 'EURINR=X',
  GBPINR_FUT: 'GBPINR=X',
  JPYINR_FUT: 'JPYINR=X',
  // Derived underlying proxies for historical candles when direct Yahoo contract isn't listed
  NIFTY_FUT: '^NSEI',
  BANKNIFTY_FUT: '^NSEBANK',
  FINNIFTY_FUT: 'NIFTY_FIN_SERVICE.NS',
  MIDCPNIFTY_FUT: 'NIFTY_MID_SELECT.NS',
  SENSEX_FUT: '^BSESN',
  BANKEX_FUT: 'BSE-BANK.BO',
  RELIANCE_FUT: 'RELIANCE.NS',
  TCS_FUT: 'TCS.NS',
  HDFCBANK_FUT: 'HDFCBANK.NS',
  INFY_FUT: 'INFY.NS',
  ICICIBANK_FUT: 'ICICIBANK.NS',
  SBIN_FUT: 'SBIN.NS',
  BHARTIARTL_FUT: 'BHARTIARTL.NS',
  AXISBANK_FUT: 'AXISBANK.NS',
  KOTAKBANK_FUT: 'KOTAKBANK.NS',
  LT_FUT: 'LT.NS',
  ITC_FUT: 'ITC.NS',
  TATAMOTORS_FUT: 'TMPV.NS',
  MCXGOLD: 'GC=F',
  MCXSILVER: 'SI=F',
  MCXCRUDEOIL: 'CL=F',
  MCXNATGAS: 'NG=F',
  MCXCOPPER: 'HG=F',
};

function reconcilePositionsWithMarket(): void {
  for (const pos of state.positions) {
    const inst = instruments.find((i) => i.symbol === pos.symbol);
    if (!inst) continue;
    // If persisted seed entry drifted >15% from real market price (e.g. old baseline), align entry close to current market
    if (Math.abs(pos.avgEntryPrice - inst.price) / Math.max(inst.price, 1) > 0.15) {
      pos.avgEntryPrice = Number((inst.price * 0.992).toFixed(2));
    }
    pos.currentPrice = inst.price;
    const diff = pos.side === 'LONG' ? inst.price - pos.avgEntryPrice : pos.avgEntryPrice - inst.price;
    pos.unrealizedPnlUSD = Number(toUSD(diff * pos.quantity, pos.nativeCurrency).toFixed(2));
    const entryUSD = toUSD(pos.avgEntryPrice * pos.quantity, pos.nativeCurrency);
    pos.unrealizedPnlPct = Number(((pos.unrealizedPnlUSD / Math.max(entryUSD, 1)) * 100).toFixed(2));
  }

  for (const trade of state.algoTrades) {
    const inst = instruments.find((i) => i.symbol === trade.symbol);
    if (!inst || trade.status !== 'OPEN') continue;
    if (Math.abs(trade.entryPrice - inst.price) / Math.max(inst.price, 1) > 0.15) {
      const strat = state.strategies.find((s) => s.id === trade.strategyId);
      const slPct = strat?.stopLossPct ?? 0.8;
      const tpPct = strat?.takeProfitPct ?? 2.2;
      const trailPct = strat?.trailingStopPct ?? 0.45;
      trade.entryPrice = roundInstPrice(trade.side === 'LONG' ? inst.price * 0.996 : inst.price * 1.004);
      trade.stopLossPrice = roundInstPrice(
        trade.side === 'LONG' ? trade.entryPrice * (1 - slPct / 100) : trade.entryPrice * (1 + slPct / 100)
      );
      trade.takeProfitPrice = roundInstPrice(
        trade.side === 'LONG' ? trade.entryPrice * (1 + tpPct / 100) : trade.entryPrice * (1 - tpPct / 100)
      );
      trade.trailingStopPrice = roundInstPrice(
        trade.side === 'LONG' ? trade.entryPrice * (1 - trailPct / 100) : trade.entryPrice * (1 + trailPct / 100)
      );
      const zones = computeZonesForTrade(trade.side, trade.entryPrice, slPct, tpPct);
      trade.demandZone = zones.demandZone;
      trade.supplyZone = zones.supplyZone;
    }
    trade.currentPrice = inst.price;
    const diff = trade.side === 'LONG' ? inst.price - trade.entryPrice : trade.entryPrice - inst.price;
    trade.unrealizedPnlUSD = Number(
      (toUSD(diff * trade.quantity, trade.nativeCurrency) - getFlatBrokerageUSD()).toFixed(2)
    );
    const entryUSD = toUSD(trade.entryPrice * trade.quantity, trade.nativeCurrency);
    trade.unrealizedPnlPct = Number(((trade.unrealizedPnlUSD / Math.max(entryUSD, 1)) * 100).toFixed(2));
  }
}

async function fetchYahooChart(yahooSym: string, range: string, interval: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      yahooSym
    )}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            regularMarketTime?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            regularMarketVolume?: number;
            previousClose?: number;
            chartPreviousClose?: number;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: (number | null)[];
              high?: (number | null)[];
              low?: (number | null)[];
              close?: (number | null)[];
              volume?: (number | null)[];
            }>;
          };
        }>;
      };
    };
    return json?.chart?.result?.[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const LIVE_FEED_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json,text/html,*/*',
};

const GROWW_INDEX_SPECS: Record<string, { exchange: 'NSE' | 'BSE'; code: string }> = {
  NIFTY50: { exchange: 'NSE', code: 'NIFTY' },
  BANKNIFTY: { exchange: 'NSE', code: 'BANKNIFTY' },
  FINNIFTY: { exchange: 'NSE', code: 'FINNIFTY' },
  MIDCPNIFTY: { exchange: 'NSE', code: 'MIDCPNIFTY' },
  SENSEX: { exchange: 'BSE', code: 'SENSEX' },
  // Groww BSE live index id for BANKEX is '14' (slug 'BANKEX' returns stale data)
  BANKEX: { exchange: 'BSE', code: '14' },
};

const MONEYCONTROL_INDEX_IDS: Record<string, string> = {
  BANKNIFTY: 'in%3Bnbx',
  NIFTY50: 'in%3BNSX',
  SENSEX: 'in%3BSEN',
};

const GROWW_STOCK_CODES: Record<string, string> = {
  RELIANCE: 'RELIANCE',
  TCS: 'TCS',
  HDFCBANK: 'HDFCBANK',
  INFY: 'INFY',
  ICICIBANK: 'ICICIBANK',
  SBIN: 'SBIN',
  BHARTIARTL: 'BHARTIARTL',
  AXISBANK: 'AXISBANK',
  KOTAKBANK: 'KOTAKBANK',
  LT: 'LT',
  ITC: 'ITC',
  TATAMOTORS: 'TMPV',
};

const GROWW_FNO_SLUGS: Record<string, string> = {
  NIFTY50: 'nifty',
  BANKNIFTY: 'nifty-bank',
  FINNIFTY: 'nifty-financial-services',
  MIDCPNIFTY: 'nifty-midcap-select',
  SENSEX: 'sp-bse-sensex',
  BANKEX: 'sp-bse-bankex',
  RELIANCE: 'reliance-industries-ltd',
  TCS: 'tata-consultancy-services-ltd',
  HDFCBANK: 'hdfc-bank-ltd',
  INFY: 'infosys-ltd',
  ICICIBANK: 'icici-bank-ltd',
  SBIN: 'state-bank-of-india',
  BHARTIARTL: 'bharti-airtel-ltd',
  AXISBANK: 'axis-bank-ltd',
  KOTAKBANK: 'kotak-mahindra-bank-ltd',
  LT: 'larsen-toubro-ltd',
  ITC: 'itc-ltd',
  TATAMOTORS: 'tata-motors-ltd',
};

const EQUITY_SPOT_FUTURES_PAIRS: Array<[string, string]> = [
  ['NIFTY50', 'NIFTY_FUT'],
  ['BANKNIFTY', 'BANKNIFTY_FUT'],
  ['FINNIFTY', 'FINNIFTY_FUT'],
  ['MIDCPNIFTY', 'MIDCPNIFTY_FUT'],
  ['SENSEX', 'SENSEX_FUT'],
  ['BANKEX', 'BANKEX_FUT'],
  ['RELIANCE', 'RELIANCE_FUT'],
  ['TCS', 'TCS_FUT'],
  ['HDFCBANK', 'HDFCBANK_FUT'],
  ['INFY', 'INFY_FUT'],
  ['ICICIBANK', 'ICICIBANK_FUT'],
  ['SBIN', 'SBIN_FUT'],
  ['BHARTIARTL', 'BHARTIARTL_FUT'],
  ['AXISBANK', 'AXISBANK_FUT'],
  ['KOTAKBANK', 'KOTAKBANK_FUT'],
  ['LT', 'LT_FUT'],
  ['ITC', 'ITC_FUT'],
  ['TATAMOTORS', 'TATAMOTORS_FUT'],
];

const CURRENCY_SPOT_FUTURES_PAIRS: Array<[string, string]> = [
  ['USDINR', 'USDINR_FUT'],
  ['EURINR', 'EURINR_FUT'],
  ['GBPINR', 'GBPINR_FUT'],
  ['JPYINR', 'JPYINR_FUT'],
];

const MCX_FEED_SPECS: Record<
  string,
  { mcSym: string; candidateExpiries: string[] }
> = {
  MCXGOLD: {
    mcSym: 'GOLD',
    candidateExpiries: ['2026-12-04', '2027-02-05', '2027-04-05'],
  },
  MCXSILVER: {
    mcSym: 'SILVER',
    candidateExpiries: ['2026-12-04', '2027-03-05', '2027-05-05'],
  },
  MCXCRUDEOIL: {
    mcSym: 'CRUDEOIL',
    candidateExpiries: ['2026-12-18', '2027-01-19', '2027-02-18'],
  },
  MCXNATGAS: {
    mcSym: 'NATURALGAS',
    candidateExpiries: ['2026-12-28', '2027-01-27', '2027-02-24'],
  },
  MCXCOPPER: {
    mcSym: 'COPPER',
    candidateExpiries: ['2026-12-31', '2027-01-29', '2027-02-26'],
  },
};

interface LiveFuturesMeta {
  contractId: string;
  exchange: string;
  expiry: string;
  lotSize: number;
}

const liveFuturesMeta = new Map<string, LiveFuturesMeta>();
let lastFuturesMetaRefreshAt = 0;
let futuresMetaRefreshInFlight: Promise<void> | null = null;
const activeMcxExpiryCache = new Map<string, string>();

function normalizeEpochSec(raw?: number | string | null): number | undefined {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 1800): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: LIVE_FEED_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const OPTION_MONTH_NUM: Record<string, string> = {
  JAN: '01',
  FEB: '02',
  MAR: '03',
  APR: '04',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AUG: '08',
  SEP: '09',
  OCT: '10',
  NOV: '11',
  DEC: '12',
};

function getTodayISTIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function parseExpiryLabelToIso(label: string): string | null {
  const trimmed = label.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const m = trimmed.toUpperCase().match(/^(\d{1,2})\s+([A-Z]{3})\s+(\d{4})$/);
  if (!m) return null;
  const mon = OPTION_MONTH_NUM[m[2]];
  if (!mon) return null;
  return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`;
}

interface LiveQuotePayload {
  price: number;
  prevClose: number;
  high?: number;
  low?: number;
  volume?: number;
  lotSize?: number;
  tsSec?: number;
}

interface GrowwDerivativesOptionChainJson {
  optionChain?: {
    expiryDetailsDto?: {
      expiryDates?: string[];
      currentExpiry?: string;
      expiryLotSize?: number;
    };
    optionChains?: Array<{
      strikePrice?: number;
      callOption?: {
        strikePrice?: number;
        growwContractId?: string;
        marketLot?: number;
        ltp?: number;
        close?: number;
        openInterest?: number;
        prevOpenInterest?: number;
        volume?: number;
      };
      putOption?: {
        strikePrice?: number;
        growwContractId?: string;
        marketLot?: number;
        ltp?: number;
        close?: number;
        openInterest?: number;
        prevOpenInterest?: number;
        volume?: number;
      };
    }>;
  };
  futures?: Array<{
    growwContractId?: string;
    expiry?: string;
    exchange?: string;
    livePrice?: {
      ltp?: number;
      close?: number;
      high?: number;
      low?: number;
      volume?: number;
      lastTradeTime?: number;
    };
  }>;
  livePrice?: {
    ltp?: number;
    value?: number;
    close?: number;
    high?: number;
    low?: number;
    volume?: number;
    tsInMillis?: number;
  };
}

async function refreshFuturesMetadata(force = false): Promise<void> {
  if (
    !force &&
    liveFuturesMeta.size >= EQUITY_SPOT_FUTURES_PAIRS.length &&
    Date.now() - lastFuturesMetaRefreshAt < 15 * 60_000
  ) {
    return;
  }
  if (futuresMetaRefreshInFlight) return futuresMetaRefreshInFlight;

  futuresMetaRefreshInFlight = (async () => {
    await Promise.all(
      EQUITY_SPOT_FUTURES_PAIRS.map(async ([spotSym, futSym]) => {
        const slug = GROWW_FNO_SLUGS[spotSym];
        if (!slug) return;
        const json = await fetchJsonWithTimeout<GrowwDerivativesOptionChainJson>(
          `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
            slug
          )}`,
          3500
        );
        const fut = json?.futures?.[0];
        const lotSize =
          typeof json?.optionChain?.expiryDetailsDto?.expiryLotSize === 'number' &&
          json.optionChain.expiryDetailsDto.expiryLotSize > 0
            ? json.optionChain.expiryDetailsDto.expiryLotSize
            : instruments.find((i) => i.symbol === spotSym)?.lotSize ?? 1;
        if (fut?.growwContractId) {
          liveFuturesMeta.set(spotSym, {
            contractId: fut.growwContractId,
            exchange: fut.exchange || (spotSym === 'SENSEX' || spotSym === 'BANKEX' ? 'BSE' : 'NSE'),
            expiry: fut.expiry || '',
            lotSize,
          });
          const spotInst = instruments.find((i) => i.symbol === spotSym);
          const futInst = instruments.find((i) => i.symbol === futSym);
          if (spotInst && lotSize > 0) spotInst.lotSize = lotSize;
          if (futInst && lotSize > 0) futInst.lotSize = lotSize;
        }
      })
    );
    lastFuturesMetaRefreshAt = Date.now();
  })().finally(() => {
    futuresMetaRefreshInFlight = null;
  });

  return futuresMetaRefreshInFlight;
}

async function fetchMoneycontrolIndexQuote(mcId: string): Promise<LiveQuotePayload | null> {
  const json = await fetchJsonWithTimeout<{
    data?: Record<string, string | number | undefined>;
  }>(`https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/${mcId}`, 1500);
  const d = json?.data;
  if (!d) return null;
  const price = Number(String(d.pricecurrent ?? '').replace(/,/g, ''));
  if (!Number.isFinite(price) || price <= 0) return null;
  const prevClose = Number(String(d.priceprevclose ?? '').replace(/,/g, ''));
  const high = Number(String(d.HIGH ?? '').replace(/,/g, ''));
  const low = Number(String(d.LOW ?? '').replace(/,/g, ''));
  const vol = Number(String(d.VOL ?? '').replace(/,/g, ''));
  return {
    price,
    prevClose: Number.isFinite(prevClose) && prevClose > 0 ? prevClose : price,
    high: Number.isFinite(high) && high > 0 ? high : undefined,
    low: Number.isFinite(low) && low > 0 ? low : undefined,
    volume: Number.isFinite(vol) && vol > 0 ? vol : undefined,
    tsSec: normalizeEpochSec(d.lastupd_epoch),
  };
}

async function fetchGrowwIndexQuote(
  exchange: 'NSE' | 'BSE',
  code: string
): Promise<LiveQuotePayload | null> {
  const d = await fetchJsonWithTimeout<{
    value?: number;
    ltp?: number;
    close?: number;
    high?: number;
    low?: number;
    volume?: number;
    tsInMillis?: number;
  }>(
    `https://groww.in/v1/api/stocks_data/v1/tr_live_indices/exchange/${exchange}/segment/CASH/${encodeURIComponent(
      code
    )}/latest`,
    1500
  );
  if (!d) return null;
  const price = typeof d.value === 'number' && d.value > 0 ? d.value : d.ltp;
  if (typeof price !== 'number' || price <= 0) return null;
  return {
    price,
    prevClose: typeof d.close === 'number' && d.close > 0 ? d.close : price,
    high: d.high,
    low: d.low,
    volume: d.volume,
    tsSec: normalizeEpochSec(d.tsInMillis),
  };
}

async function fetchGrowwCashStockQuote(code: string): Promise<LiveQuotePayload | null> {
  const d = await fetchJsonWithTimeout<{
    ltp?: number;
    close?: number;
    high?: number;
    low?: number;
    volume?: number;
    tsInMillis?: number;
  }>(
    `https://groww.in/v1/api/stocks_data/v1/tr_live_prices/exchange/NSE/segment/CASH/${encodeURIComponent(
      code
    )}/latest`,
    1500
  );
  if (!d || typeof d.ltp !== 'number' || d.ltp <= 0) return null;
  return {
    price: d.ltp,
    prevClose: typeof d.close === 'number' && d.close > 0 ? d.close : d.ltp,
    high: d.high,
    low: d.low,
    volume: d.volume,
    tsSec: normalizeEpochSec(d.tsInMillis),
  };
}

async function fetchGrowwFuturesLiveQuote(
  meta: LiveFuturesMeta
): Promise<LiveQuotePayload | null> {
  const d = await fetchJsonWithTimeout<{
    ltp?: number;
    close?: number;
    high?: number;
    low?: number;
    volume?: number;
    tsInMillis?: number;
    lastTradeTime?: number;
  }>(
    `https://groww.in/v1/api/stocks_fo_data/v1/tr_live_prices/exchange/${encodeURIComponent(
      meta.exchange
    )}/segment/FNO/${encodeURIComponent(meta.contractId)}/latest`,
    1500
  );
  if (!d || typeof d.ltp !== 'number' || d.ltp <= 0) return null;
  return {
    price: d.ltp,
    prevClose: typeof d.close === 'number' && d.close > 0 ? d.close : d.ltp,
    high: d.high,
    low: d.low,
    volume: d.volume,
    lotSize: meta.lotSize,
    tsSec: normalizeEpochSec(d.tsInMillis ?? d.lastTradeTime),
  };
}

async function fetchMoneycontrolMcxQuote(
  mcSym: string,
  expiry: string
): Promise<LiveQuotePayload | null> {
  const json = await fetchJsonWithTimeout<{
    code?: string;
    data?: Record<string, string | number | undefined>;
  }>(
    `https://priceapi.moneycontrol.com/pricefeed/mcx/commodityfutures/${encodeURIComponent(
      mcSym
    )}?expiry=${encodeURIComponent(expiry)}`,
    1800
  );
  const d = json?.data;
  if (!d) return null;
  const lastPrice = Number(d.lastPrice);
  if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;
  const prevClose = Number(d.prevClose);
  const highPrice = Number(d.highPrice);
  const lowPrice = Number(d.lowPrice);
  const tradedVol = Number(d.tradedVol);
  const lotSize = Number(d.lotSize);
  return {
    price: lastPrice,
    prevClose: Number.isFinite(prevClose) && prevClose > 0 ? prevClose : lastPrice,
    high: Number.isFinite(highPrice) && highPrice > 0 ? highPrice : undefined,
    low: Number.isFinite(lowPrice) && lowPrice > 0 ? lowPrice : undefined,
    volume: Number.isFinite(tradedVol) && tradedVol > 0 ? tradedVol : undefined,
    lotSize: Number.isFinite(lotSize) && lotSize > 0 ? lotSize : undefined,
    tsSec: normalizeEpochSec(d.lastupdEpoch),
  };
}

interface LiveChainSentimentStats {
  totalPutOI: number;
  totalCallOI: number;
  totalPutVol: number;
  totalCallVol: number;
  totalPutOiChg: number;
  totalCallOiChg: number;
  avgCallIV: number;
  avgPutIV: number;
  ivSkew: number;
}

interface OptionChainCacheEntry {
  fetchedAt: number;
  snapshot: OptionChainSnapshot;
  stats: LiveChainSentimentStats;
}

const liveOptionChainCache = new Map<string, OptionChainCacheEntry>();

let cachedIndiaVix: { fetchedAt: number; value: number } | null = null;

async function fetchLiveIndiaVix(): Promise<number> {
  if (cachedIndiaVix && Date.now() - cachedIndiaVix.fetchedAt < 15_000) {
    return cachedIndiaVix.value;
  }
  try {
    const json = await fetchJsonWithTimeout<{
      value?: number;
      ltp?: number;
      close?: number;
    }>(
      'https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/INDIAVIX',
      2000
    );
    const val =
      typeof json?.value === 'number' && json.value > 0
        ? json.value
        : typeof json?.ltp === 'number' && json.ltp > 0
        ? json.ltp
        : 0;
    if (val > 0) {
      const rounded = Number(val.toFixed(2));
      cachedIndiaVix = { fetchedAt: Date.now(), value: rounded };
      return rounded;
    }
  } catch {
    // fallback below
  }
  try {
    const yc = await fetchYahooChart('^INDIAVIX', '5d', '1d');
    const px = yc?.meta?.regularMarketPrice;
    if (typeof px === 'number' && px > 0) {
      const rounded = Number(px.toFixed(2));
      cachedIndiaVix = { fetchedAt: Date.now(), value: rounded };
      return rounded;
    }
  } catch {
    // ignore
  }
  return cachedIndiaVix?.value ?? 15.77;
}

async function fetchLiveGrowwOptionChain(
  inst: MarketInstrument,
  requestedExpiry?: string
): Promise<OptionChainSnapshot | null> {
  const baseSym = getBaseUnderlyingSymbol(inst.symbol);
  const slug = GROWW_FNO_SLUGS[baseSym];
  if (!slug) return null;

  const isoReq = requestedExpiry ? parseExpiryLabelToIso(requestedExpiry) : null;
  const cacheKey = `${baseSym}:${isoReq || 'default'}`;
  const cached = liveOptionChainCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 800) {
    return cached.snapshot;
  }

  try {
    const url = isoReq
      ? `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
          slug
        )}?expiry=${encodeURIComponent(isoReq)}`
      : `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
          slug
        )}`;
    const json = await fetchJsonWithTimeout<GrowwDerivativesOptionChainJson>(url, 2500);

    const oc = json?.optionChain;
    const contracts = oc?.optionChains;
    if (!oc || !Array.isArray(contracts) || contracts.length === 0) return null;

    const spotInst = instruments.find((i) => i.symbol === baseSym) ?? inst;
    const futInst = instruments.find((i) => i.symbol === getFuturesSymbol(baseSym));

    // Use live Spot from oc.livePrice if fresher than current spotInst timestamp
    const ocSpotTs = normalizeEpochSec(json?.livePrice?.tsInMillis);
    const ocSpotVal =
      typeof json?.livePrice?.value === 'number' && json.livePrice.value > 0
        ? json.livePrice.value
        : typeof json?.livePrice?.ltp === 'number' && json.livePrice.ltp > 0
        ? json.livePrice.ltp
        : undefined;
    if (
      ocSpotVal &&
      (!spotInst.lastMarketTimestamp || !ocSpotTs || ocSpotTs > spotInst.lastMarketTimestamp)
    ) {
      spotInst.price = Number(ocSpotVal.toFixed(2));
      spotInst.basePrice = spotInst.price;
      if (ocSpotTs) spotInst.lastMarketTimestamp = ocSpotTs;
    }
    const spotPrice = spotInst.price;

    const dto = oc.expiryDetailsDto;
    const lotSize =
      typeof dto?.expiryLotSize === 'number' && dto.expiryLotSize > 0
        ? dto.expiryLotSize
        : spotInst.lotSize;
    if (lotSize > 0) {
      spotInst.lotSize = lotSize;
      if (futInst) futInst.lotSize = lotSize;
    }

    const todayIso = getTodayISTIso(new Date());
    const todayMidnightMs = new Date(`${todayIso}T00:00:00Z`).getTime();
    const rawExpiries = Array.isArray(dto?.expiryDates) ? dto!.expiryDates! : [];
    const supportsWeekly = baseSym === 'NIFTY50' || baseSym === 'SENSEX';
    const exchangeRule =
      spotInst.exchange === 'BSE'
        ? supportsWeekly
          ? 'BSE Thursday Cycle · Weekly & Monthly'
          : 'BSE Thursday Cycle · Monthly Only'
        : supportsWeekly
        ? 'NSE Tuesday Cycle · Weekly & Monthly'
        : 'NSE Tuesday Cycle · Monthly Only';

    // Determine which ISO expiry in each calendar month is the final (monthly) expiry
    const lastIsoByMonth = new Map<string, string>();
    for (const expIso of rawExpiries) {
      const ym = expIso.slice(0, 7);
      const prev = lastIsoByMonth.get(ym);
      if (!prev || expIso > prev) lastIsoByMonth.set(ym, expIso);
    }

    const availableExpiries: ExpirySeries[] = rawExpiries
      .filter((expIso) => /^\d{4}-\d{2}-\d{2}$/.test(expIso) && expIso >= todayIso)
      .map((expIso) => {
        const expMs = new Date(`${expIso}T00:00:00Z`).getTime();
        const days = Math.max(1, Math.round((expMs - todayMidnightMs) / 86400000));
        const val = formatExpiryLabelDate(new Date(expMs));
        const isMonthly = !supportsWeekly || lastIsoByMonth.get(expIso.slice(0, 7)) === expIso;
        const kind: ExpirySeries['kind'] = isMonthly ? 'MONTHLY' : 'WEEKLY';
        return {
          label: `${val} (${kind === 'MONTHLY' ? 'Monthly' : 'Weekly'})`,
          value: val,
          days,
          kind,
          exchangeDayRule: exchangeRule,
        };
      });

    const curExpIso =
      dto?.currentExpiry && /^\d{4}-\d{2}-\d{2}$/.test(dto.currentExpiry)
        ? dto.currentExpiry
        : rawExpiries[0] || todayIso;

    if (!isoReq && curExpIso === todayIso) {
      let nearestContract: (typeof contracts)[number] | undefined;
      let nearestDist = Infinity;
      for (const c of contracts) {
        const sp = c.strikePrice ?? c.callOption?.strikePrice ?? c.putOption?.strikePrice ?? 0;
        if (!sp) continue;
        const d = Math.abs(sp / 100 - spotPrice);
        if (d < nearestDist) {
          nearestDist = d;
          nearestContract = c;
        }
      }
      const cLtp = nearestContract?.callOption?.ltp ?? 0;
      const pLtp = nearestContract?.putOption?.ltp ?? 0;
      const nextIso = rawExpiries.find((exp) => /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp > todayIso);
      if (nextIso && (cLtp <= 0.25 || pLtp <= 0.25)) {
        const nextLabel = formatExpiryLabelDate(new Date(`${nextIso}T00:00:00Z`));
        const rolled = await fetchLiveGrowwOptionChain(inst, nextLabel);
        if (rolled) {
          const rolledEntry = liveOptionChainCache.get(`${baseSym}:${nextIso}`);
          if (rolledEntry) {
            liveOptionChainCache.set(cacheKey, rolledEntry);
          }
          return rolled;
        }
      }
    }
    const curExpMs = new Date(`${curExpIso}T00:00:00Z`).getTime();
    const resolvedExpiry = formatExpiryLabelDate(new Date(curExpMs));
    const daysToExpiry = Math.max(1, Math.round((curExpMs - todayMidnightMs) / 86400000));
    const T = Math.max(daysToExpiry, 1) / 365;
    const r = 0.065;

    // Sort all contracts by strike ascending
    const validContracts = contracts
      .filter((c) => {
        const sp = c.strikePrice ?? c.callOption?.strikePrice ?? c.putOption?.strikePrice ?? 0;
        return typeof sp === 'number' && sp > 0;
      })
      .sort((a, b) => {
        const sa = a.strikePrice ?? a.callOption?.strikePrice ?? a.putOption?.strikePrice ?? 0;
        const sb = b.strikePrice ?? b.callOption?.strikePrice ?? b.putOption?.strikePrice ?? 0;
        return sa - sb;
      });
    if (validContracts.length === 0) return null;

    // Compute total Call & Put OI, Volume & Chg OI across full chain for accurate PCR
    let fullCallOI = 0;
    let fullPutOI = 0;
    let fullCallVol = 0;
    let fullPutVol = 0;
    let fullCallOiChg = 0;
    let fullPutOiChg = 0;
    for (const c of validContracts) {
      const cLot = c.callOption?.marketLot || lotSize || 1;
      const pLot = c.putOption?.marketLot || lotSize || 1;
      const cOI = (c.callOption?.openInterest ?? 0) * cLot;
      const pOI = (c.putOption?.openInterest ?? 0) * pLot;
      const cPrev = (c.callOption?.prevOpenInterest ?? 0) * cLot;
      const pPrev = (c.putOption?.prevOpenInterest ?? 0) * pLot;
      fullCallOI += cOI;
      fullPutOI += pOI;
      fullCallOiChg += cOI - cPrev;
      fullPutOiChg += pOI - pPrev;
      fullCallVol += Math.max(0, Math.round(c.callOption?.volume ?? 0));
      fullPutVol += Math.max(0, Math.round(c.putOption?.volume ?? 0));
    }

    // Locate closest strike to spotPrice (ATM)
    let atmIdx = 0;
    let minDist = Infinity;
    for (let i = 0; i < validContracts.length; i++) {
      const sp =
        validContracts[i].strikePrice ??
        validContracts[i].callOption?.strikePrice ??
        validContracts[i].putOption?.strikePrice ??
        0;
      const k = sp / 100;
      const d = Math.abs(k - spotPrice);
      if (d < minDist) {
        minDist = d;
        atmIdx = i;
      }
    }

    const startIdx = Math.max(0, Math.min(validContracts.length - 21, atmIdx - 10));
    const endIdx = Math.min(validContracts.length, startIdx + 21);
    const windowContracts = validContracts.slice(startIdx, endIdx);

    const step = getOptionStrikeStep(spotInst);
    const rows: OptionChainRow[] = windowContracts.map((c, localIdx) => {
      const globalIdx = startIdx + localIdx;
      const rawSp = c.strikePrice ?? c.callOption?.strikePrice ?? c.putOption?.strikePrice ?? 0;
      const strike = Number((rawSp / 100).toFixed(step % 1 !== 0 ? 2 : 0));

      const buildSide = (
        side: typeof c.callOption,
        isCall: boolean
      ): OptionChainRow['call'] => {
        const sideLot = side?.marketLot || lotSize || 1;
        const rawLtp =
          typeof side?.ltp === 'number' && side.ltp > 0
            ? side.ltp
            : typeof side?.close === 'number' && side.close > 0
            ? side.close
            : 0.05;
        const ltp = Number(rawLtp.toFixed(2));
        const spread = Math.max(0.05, Number((ltp * 0.005).toFixed(2)));
        const oi = Math.max(0, Math.round((side?.openInterest ?? 0) * sideLot));
        const prevOI = Math.max(0, Math.round((side?.prevOpenInterest ?? 0) * sideLot));
        const oiChange = oi - prevOI;
        // In /derivatives/ JSON endpoint, volume is already reported in share quantity
        const volume = Math.max(0, Math.round(side?.volume ?? 0));

        const solvedSigma = solveImpliedVolatility(
          spotPrice,
          strike,
          T,
          ltp,
          isCall,
          r,
          spotInst.volatility
        );
        const bs = computeBlackScholesGreeks(spotPrice, strike, T, solvedSigma, isCall, r);

        return {
          contractSymbol:
            side?.growwContractId || `${baseSym}_${strike}_${isCall ? 'CE' : 'PE'}`,
          ltp,
          bid: Number(Math.max(0.05, ltp - spread).toFixed(2)),
          ask: Number((ltp + spread).toFixed(2)),
          iv: bs.ivPct,
          oi,
          oiChange,
          volume,
          delta: bs.delta,
          gamma: bs.gamma,
          theta: bs.theta,
          vega: bs.vega,
        };
      };

      return {
        strike,
        isATM: globalIdx === atmIdx,
        call: buildSide(c.callOption, true),
        put: buildSide(c.putOption, false),
      };
    });

    // Compute Max Pain across sliced liquid strikes
    let minPain = Infinity;
    let maxPain = rows.find((rRow) => rRow.isATM)?.strike ?? spotPrice;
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

    const nearFut = json?.futures?.[0];
    const futLiveLtp = nearFut?.livePrice?.ltp;
    if (futInst && typeof futLiveLtp === 'number' && futLiveLtp > 0) {
      const fTs = normalizeEpochSec(nearFut?.livePrice?.lastTradeTime);
      if (!futInst.lastMarketTimestamp || !fTs || fTs >= futInst.lastMarketTimestamp) {
        futInst.price = Number(futLiveLtp.toFixed(2));
        futInst.basePrice = futInst.price;
        if (fTs) futInst.lastMarketTimestamp = fTs;
      }
    }
    const futuresPrice =
      futInst && futInst.price > 0
        ? futInst.price
        : typeof futLiveLtp === 'number' && futLiveLtp > 0
        ? Number(futLiveLtp.toFixed(2))
        : Number((spotPrice * Math.exp(r * T)).toFixed(2));

    const atmRow = rows.find((rRow) => rRow.isATM);
    const atmIV =
      atmRow && atmRow.call.iv > 0
        ? atmRow.call.iv
        : atmRow && atmRow.put.iv > 0
        ? atmRow.put.iv
        : Number((spotInst.volatility * 100).toFixed(1));

    const minMeaningfulLtp = spotPrice > 100 ? 1.0 : 0.02;
    const nearAtmRows = [...rows]
      .sort((a, b) => Math.abs(a.strike - spotPrice) - Math.abs(b.strike - spotPrice))
      .slice(0, 9);
    const callIvs = nearAtmRows
      .filter(
        (rRow) =>
          rRow.strike >= spotPrice - step &&
          rRow.call.ltp >= minMeaningfulLtp &&
          rRow.call.iv > 6 &&
          rRow.call.iv < 95
      )
      .slice(0, 5)
      .map((rRow) => rRow.call.iv);
    const putIvs = nearAtmRows
      .filter(
        (rRow) =>
          rRow.strike <= spotPrice + step &&
          rRow.put.ltp >= minMeaningfulLtp &&
          rRow.put.iv > 6 &&
          rRow.put.iv < 95
      )
      .slice(0, 5)
      .map((rRow) => rRow.put.iv);
    const fallbackIvPct = Number((spotInst.volatility * 100).toFixed(2));
    const avgCallIV = callIvs.length
      ? Number((callIvs.reduce((s, v) => s + v, 0) / callIvs.length).toFixed(2))
      : fallbackIvPct;
    const avgPutIV = putIvs.length
      ? Number((putIvs.reduce((s, v) => s + v, 0) / putIvs.length).toFixed(2))
      : fallbackIvPct;
    const ivSkew = Number((avgPutIV - avgCallIV).toFixed(2));

    const stats: LiveChainSentimentStats = {
      totalPutOI: Math.round(fullPutOI),
      totalCallOI: Math.round(fullCallOI),
      totalPutVol: Math.round(fullPutVol),
      totalCallVol: Math.round(fullCallVol),
      totalPutOiChg: Math.round(fullPutOiChg),
      totalCallOiChg: Math.round(fullCallOiChg),
      avgCallIV,
      avgPutIV,
      ivSkew,
    };

    const snapshot: OptionChainSnapshot = {
      underlying: inst.symbol,
      spotPrice,
      futuresPrice,
      basis: Number((futuresPrice - spotPrice).toFixed(2)),
      expiry: resolvedExpiry,
      daysToExpiry,
      strikeStep: step,
      exchangeDayRule: exchangeRule,
      availableExpiries,
      pcr: Number((fullPutOI / Math.max(fullCallOI, 1)).toFixed(2)),
      maxPain,
      atmIV,
      rows,
    };

    liveOptionChainCache.set(cacheKey, { fetchedAt: Date.now(), snapshot, stats });
    return snapshot;
  } catch {
    return null;
  }
}

function scorePcrToMeter(pcr: number): number {
  if (!Number.isFinite(pcr) || pcr <= 0) return 50;
  if (pcr < 0.65) return Math.max(3, (pcr / 0.65) * 20);
  if (pcr < 0.85) return 20 + ((pcr - 0.65) / 0.2) * 20;
  if (pcr < 1.1) return 40 + ((pcr - 0.85) / 0.25) * 20;
  if (pcr < 1.35) return 60 + ((pcr - 1.1) / 0.25) * 20;
  return Math.min(97, 80 + ((pcr - 1.35) / 0.65) * 17);
}

function getSentimentPlaybookForRegime(regime: SentimentRegime): {
  regimeLabel: string;
  playbook: SentimentPlaybookItem[];
} {
  switch (regime) {
    case 'EXTREME_BULLISH':
      return {
        regimeLabel: 'EXTREME BULLISH',
        playbook: [
          {
            strategyId: 'BULL_PUT_SPREAD',
            title: '1. Bull Put Spread (Credit)',
            badge: 'Support Put Selling',
            rationale: 'Sell OTM Put below strong Put-wall support to capture high bullish momentum.',
          },
          {
            strategyId: 'CALL_RATIO_BACK_SPREAD',
            title: '2. Call Ratio Back Spread',
            badge: 'Breakout Convexity',
            rationale: 'Sell 1x ATM Call and buy 2x OTM Calls to catch runaway upside acceleration.',
          },
        ],
      };
    case 'MODERATELY_BULLISH':
      return {
        regimeLabel: 'MODERATELY BULLISH',
        playbook: [
          {
            strategyId: 'BULL_CALL_SPREAD',
            title: '1. Bull Call Spread (Debit)',
            badge: 'Controlled Upside',
            rationale: 'Buy ATM Call and sell higher OTM Call to capture bullish continuation.',
          },
          {
            strategyId: 'BULL_PUT_SPREAD',
            title: '2. Bull Put Spread (Credit)',
            badge: 'Theta + Support',
            rationale: 'Sell OTM Put above strong support to collect steady premium decay.',
          },
        ],
      };
    case 'NEUTRAL':
      return {
        regimeLabel: 'NEUTRAL',
        playbook: [
          {
            strategyId: 'SHORT_IRON_CONDOR',
            title: '1. Short Iron Condor (Credit)',
            badge: 'Rangebound Theta',
            rationale: 'Sell OTM Put & Call spreads outside expected range to harvest time decay.',
          },
          {
            strategyId: 'IRON_BUTTERFLY',
            title: '2. Iron Butterfly (Credit)',
            badge: 'Max Pain Pin',
            rationale: 'Short ATM Straddle with outer wings while spot consolidates near equilibrium.',
          },
        ],
      };
    case 'MODERATELY_BEARISH':
      return {
        regimeLabel: 'MODERATELY BEARISH',
        playbook: [
          {
            strategyId: 'BEAR_PUT_SPREAD',
            title: '1. Bear Put Spread (Debit)',
            badge: 'Controlled Downside',
            rationale: 'Buy ATM Put and sell lower OTM Put to capture bearish follow-through.',
          },
          {
            strategyId: 'BEAR_CALL_SPREAD',
            title: '2. Bear Call Spread (Credit)',
            badge: 'Call-Wall Cap',
            rationale: 'Sell OTM Call below active Call-writing resistance to monetize time decay.',
          },
        ],
      };
    case 'EXTREME_BEARISH':
      return {
        regimeLabel: 'EXTREME BEARISH',
        playbook: [
          {
            strategyId: 'PUT_RATIO_BACK_SPREAD',
            title: '1. Put Ratio Back Spread',
            badge: 'Downside Expansion',
            rationale: 'Sell 1x ATM Put and buy 2x OTM Puts for sharp tail downside protection.',
          },
          {
            strategyId: 'BEAR_CALL_SPREAD',
            title: '2. Bear Call Spread (Credit)',
            badge: 'Oversold Guard',
            rationale: 'Sell resistance Calls while capping upside squeeze risk in oversold conditions.',
          },
        ],
      };
  }
}

async function buildInstrumentSentimentSnapshot(params: {
  symbol: string;
  underlying?: string;
  displayName?: string;
  price?: number;
  prevClose?: number;
  changePct?: number;
}): Promise<MarketSentimentSnapshot> {
  const rawSym = params.symbol.toUpperCase();
  const baseSym = getBaseUnderlyingSymbol(
    params.underlying ? params.underlying.toUpperCase() : rawSym
  );
  const baseInst =
    instruments.find((i) => i.symbol === baseSym) ??
    instruments.find((i) => i.symbol === rawSym) ??
    instruments[0];
  const chartInst = instruments.find((i) => i.symbol === rawSym) ?? baseInst;

  const livePrice =
    typeof params.price === 'number' && params.price > 0 ? params.price : chartInst.price;
  const livePrevClose =
    typeof params.prevClose === 'number' && params.prevClose > 0
      ? params.prevClose
      : chartInst.prevClose || livePrice;
  const liveChange = Number((livePrice - livePrevClose).toFixed(2));
  const liveChangePct =
    typeof params.changePct === 'number' && Number.isFinite(params.changePct)
      ? Number(params.changePct.toFixed(2))
      : livePrevClose > 0
      ? Number((((livePrice - livePrevClose) / livePrevClose) * 100).toFixed(2))
      : chartInst.changePct;

  const [indiaVix, liveChain, recentCandles] = await Promise.all([
    fetchLiveIndiaVix(),
    fetchLiveGrowwOptionChain(baseInst),
    fetchCandlesForInstrument(chartInst, '15m', 30),
  ]);

  let totalPutOI = 0;
  let totalCallOI = 0;
  let totalPutVol = 0;
  let totalCallVol = 0;
  let totalPutOiChg = 0;
  let totalCallOiChg = 0;
  let avgCallIV = Number((baseInst.volatility * 100).toFixed(2));
  let avgPutIV = Number((baseInst.volatility * 100).toFixed(2));
  let ivSkew = 0;
  let dataSource: MarketSentimentSnapshot['dataSource'] = 'LIVE_SYNTHETIC_MODEL';

  const cachedStats = liveChain
    ? liveOptionChainCache.get(`${baseSym}:default`)?.stats
    : undefined;

  if (liveChain && cachedStats) {
    totalPutOI = cachedStats.totalPutOI;
    totalCallOI = cachedStats.totalCallOI;
    totalPutVol = cachedStats.totalPutVol;
    totalCallVol = cachedStats.totalCallVol;
    totalPutOiChg = cachedStats.totalPutOiChg;
    totalCallOiChg = cachedStats.totalCallOiChg;
    avgCallIV = cachedStats.avgCallIV;
    avgPutIV = cachedStats.avgPutIV;
    ivSkew = cachedStats.ivSkew;
    dataSource = 'LIVE_EXCHANGE_CHAIN';
  } else {
    // Fallback for MCX commodities, Currency, or equities outside Groww F&O cache
    const validExpiries = getInstrumentExpiries(baseInst);
    const firstExp = validExpiries[0];
    const synChain = generateOptionChain(
      baseInst,
      firstExp?.value || '29 DEC 2026',
      firstExp?.days ?? 7
    );

    let buyBiasMultiplier = 1;
    if (baseInst.assetClass === 'COMMODITIES') {
      try {
        const deepSnap = await getInstitutionalDeepSnapshot(false);
        const comm = deepSnap.commodities.find((c) => c.symbol === baseSym);
        if (comm) {
          dataSource = 'LIVE_MCX_SYNTHETIC';
          const ratio = comm.buySellRatio > 0 ? comm.buySellRatio : 1;
          buyBiasMultiplier = Math.max(0.55, Math.min(1.65, ratio));
        }
      } catch {
        // ignore and keep neutral multiplier
      }
    }

    for (const rRow of synChain.rows) {
      totalPutOI += rRow.put.oi;
      totalCallOI += rRow.call.oi;
      totalPutVol += rRow.put.volume;
      totalCallVol += rRow.call.volume;
      totalPutOiChg += rRow.put.oiChange;
      totalCallOiChg += rRow.call.oiChange;
    }

    if (buyBiasMultiplier !== 1) {
      totalPutOI = Math.round(totalPutOI * buyBiasMultiplier);
      totalPutVol = Math.round(totalPutVol * Math.pow(buyBiasMultiplier, 0.8));
      totalPutOiChg = Math.round(totalPutOiChg * buyBiasMultiplier);
    }

    const nearRows = [...synChain.rows]
      .sort((a, b) => Math.abs(a.strike - baseInst.price) - Math.abs(b.strike - baseInst.price))
      .slice(0, 7);
    if (nearRows.length > 0) {
      avgCallIV = Number(
        (nearRows.reduce((s, rRow) => s + rRow.call.iv, 0) / nearRows.length).toFixed(2)
      );
      avgPutIV = Number(
        (nearRows.reduce((s, rRow) => s + rRow.put.iv, 0) / nearRows.length).toFixed(2)
      );
      ivSkew = Number((avgPutIV - avgCallIV).toFixed(2));
    }
  }

  const pcrOI = Number((totalPutOI / Math.max(totalCallOI, 1)).toFixed(2));
  const pcrVolume = Number((totalPutVol / Math.max(totalCallVol, 1)).toFixed(2));

  let chgOiPcr = 1.0;
  if (totalCallOiChg > 0) {
    chgOiPcr = Number((totalPutOiChg / totalCallOiChg).toFixed(2));
  } else if (totalCallOiChg < 0 && totalPutOiChg > 0) {
    chgOiPcr = Number(Math.min(9.99, totalPutOiChg / Math.max(Math.abs(totalCallOiChg), 1)).toFixed(2));
  } else if (totalCallOiChg < 0 && totalPutOiChg < 0) {
    chgOiPcr = Number(
      (Math.abs(totalCallOiChg) / Math.max(Math.abs(totalPutOiChg), 1)).toFixed(2)
    );
  } else if (totalPutOiChg !== 0) {
    chgOiPcr = totalPutOiChg > 0 ? 2.0 : -1.0;
  }

  // Breadth computation from live tracked constituents & 15m intraday bars
  let advances = 0;
  let declines = 0;
  let breadthLabel = 'Constituent Market Breadth';
  const SECTOR_MAP: Record<string, string[]> = {
    BANKNIFTY: ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK'],
    BANKEX: ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK'],
    FINNIFTY: ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK'],
  };

  if (baseInst.assetClass === 'INDICES') {
    const sectorSyms = SECTOR_MAP[baseSym];
    const stockPool = instruments.filter(
      (i) => i.assetClass === 'STOCKS' && (!sectorSyms || sectorSyms.includes(i.symbol))
    );
    const stockAdv = stockPool.filter((i) => i.changePct >= 0).length;
    const stockDec = stockPool.length - stockAdv;
    const barSlice = recentCandles.slice(-18);
    const barAdv = barSlice.filter((c) => c.close >= c.open).length;
    const barDec = barSlice.length - barAdv;
    advances = stockAdv + barAdv;
    declines = stockDec + barDec;
    breadthLabel = sectorSyms ? 'Sector & Intraday Breadth' : 'Constituent Market Breadth';
  } else {
    const barSlice = recentCandles.slice(-24);
    advances = barSlice.filter((c) => c.close >= c.open).length;
    declines = barSlice.length - advances;
    breadthLabel = 'Intraday Bar Breadth';
  }

  const totalBreadthCount = Math.max(1, advances + declines);
  const bullBreadthPct = Math.round((advances / totalBreadthCount) * 100);

  // Composite Bull / Bear Sentiment Score (0..100)
  const pcrOiScore = scorePcrToMeter(pcrOI);
  const pcrVolScore = scorePcrToMeter(pcrVolume);
  const chgRatioSigned =
    (totalPutOiChg - totalCallOiChg) /
    Math.max(Math.abs(totalPutOiChg) + Math.abs(totalCallOiChg), 1);
  const chgFlowScore = 50 + chgRatioSigned * 48;
  const priceScore = 50 + Math.max(-45, Math.min(45, liveChangePct * 15));

  const rawComposite =
    0.4 * pcrOiScore +
    0.18 * pcrVolScore +
    0.17 * chgFlowScore +
    0.15 * bullBreadthPct +
    0.1 * priceScore;

  const sentimentScore = Number(Math.max(2, Math.min(98, rawComposite)).toFixed(1));
  const bullPct = sentimentScore;
  const bearPct = Number((100 - bullPct).toFixed(1));

  let regime: SentimentRegime = 'NEUTRAL';
  if (sentimentScore < 20) regime = 'EXTREME_BEARISH';
  else if (sentimentScore < 42) regime = 'MODERATELY_BEARISH';
  else if (sentimentScore < 58) regime = 'NEUTRAL';
  else if (sentimentScore < 80) regime = 'MODERATELY_BULLISH';
  else regime = 'EXTREME_BULLISH';

  const { regimeLabel, playbook } = getSentimentPlaybookForRegime(regime);

  const signedPctStr = `${liveChangePct >= 0 ? '+' : ''}${liveChangePct.toFixed(2)}%`;
  const oiAction =
    totalPutOiChg > totalCallOiChg
      ? 'healthy Put writing'
      : totalCallOiChg > totalPutOiChg
      ? 'dominant Call writing'
      : 'balanced Put/Call positioning';
  let interpretation = '';
  if (regime === 'EXTREME_BULLISH' || regime === 'MODERATELY_BULLISH') {
    interpretation = `Buyers maintain clear control: ${rawSym} moves ${signedPctStr} with ${bullBreadthPct}% bullish breadth (${advances} Adv vs ${declines} Dec) and ${oiAction} (PCR ${pcrOI.toFixed(2)}).`;
  } else if (regime === 'EXTREME_BEARISH' || regime === 'MODERATELY_BEARISH') {
    interpretation = `Sellers hold the upper hand: ${rawSym} trades ${signedPctStr} with cautious breadth (${advances} Adv vs ${declines} Dec) and ${oiAction} (PCR ${pcrOI.toFixed(2)}).`;
  } else {
    interpretation = `Two-way equilibrium in ${rawSym} (${signedPctStr}): breadth sits at ${bullBreadthPct}% (${advances} Adv vs ${declines} Dec) with balanced option OI (PCR ${pcrOI.toFixed(2)}).`;
  }

  return {
    symbol: rawSym,
    baseSymbol: baseSym,
    displayName: params.displayName || chartInst.name,
    assetClass: chartInst.assetClass,
    fetchedAt: new Date().toISOString(),
    price: livePrice,
    prevClose: livePrevClose,
    change: liveChange,
    changePct: liveChangePct,
    sentimentScore,
    bullPct,
    bearPct,
    regime,
    regimeLabel,
    pcrOI,
    totalPutOI,
    totalCallOI,
    pcrVolume,
    totalPutVol,
    totalCallVol,
    chgOiPcr,
    totalPutOiChg,
    totalCallOiChg,
    breadthLabel,
    advances,
    declines,
    bullBreadthPct,
    indiaVix,
    avgCallIV,
    avgPutIV,
    ivSkew,
    interpretation,
    playbook,
    dataSource,
  };
}

let lastMarketSyncAt = new Date().toISOString();
let syncedHolidays: ExchangeHolidayEntry[] = [...BASE_EXCHANGE_HOLIDAYS];
let lastHolidaySyncAt = new Date().toISOString();
let syncedHolidaySources: string[] = [
  'Official Indian Exchange Calendars (NSE / NFO / BSE / NSE-CDS / MCX)',
];

async function syncHolidayCalendar(): Promise<GlobalMarketsCalendarSnapshot> {
  const now = new Date();
  syncedHolidays = [...BASE_EXCHANGE_HOLIDAYS];
  lastHolidaySyncAt = now.toISOString();
  syncedHolidaySources = [
    'Official Indian Exchange Calendars (NSE / NFO / BSE / NSE-CDS / MCX)',
  ];

  for (const inst of instruments) {
    inst.marketStatus = isExchangeOpen(inst.exchange, now, syncedHolidays) ? 'OPEN' : 'CLOSED';
  }

  return buildGlobalMarketsSnapshot(now);
}

function buildGlobalMarketsSnapshot(now: Date = new Date()): GlobalMarketsCalendarSnapshot {
  const exchanges = EXCHANGE_SCHEDULES.map((sched) =>
    getExchangeSessionStatus(sched.exchange, now, syncedHolidays)
  );
  const openCount = exchanges.filter((e) => e.isOpen).length;
  const closedCount = exchanges.length - openCount;
  const holidayCountToday = exchanges.filter(
    (e) =>
      e.activeHoliday !== null &&
      (e.status === 'HOLIDAY' || e.activeHoliday.marketAction !== 'OPEN_REGULAR')
  ).length;

  return {
    generatedAt: now.toISOString(),
    lastHolidaySyncAt,
    syncedSources: syncedHolidaySources,
    openCount,
    closedCount,
    holidayCountToday,
    exchanges,
    holidays: syncedHolidays,
  };
}

let syncInFlight: Promise<{ updatedCount: number; syncedAt: string }> | null = null;

async function syncLiveMarketData(options?: {
  skipBroadcast?: boolean;
}): Promise<{ updatedCount: number; syncedAt: string }> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    let updatedCount = 0;
    const syncNow = new Date();
    const todayIso = getTodayISTIso(syncNow);

    for (const inst of instruments) {
      inst.marketStatus = isExchangeOpen(inst.exchange, syncNow, syncedHolidays) ? 'OPEN' : 'CLOSED';
    }

    if (liveFuturesMeta.size === 0) {
      await refreshFuturesMetadata(true);
    } else if (Date.now() - lastFuturesMetaRefreshAt >= 15 * 60_000) {
      refreshFuturesMetadata(true).catch(() => {});
    }

    const applyInstrumentQuote = (
      inst: MarketInstrument,
      quote: LiveQuotePayload
    ) => {
      const decimals = quote.price < 10 ? 4 : 2;
      inst.price = Number(quote.price.toFixed(decimals));
      inst.basePrice = inst.price;
      inst.prevClose = Number(quote.prevClose.toFixed(decimals));
      inst.change = Number((inst.price - inst.prevClose).toFixed(decimals));
      inst.changePct = Number(((inst.change / Math.max(inst.prevClose, 0.0001)) * 100).toFixed(2));
      if (typeof quote.high === 'number' && quote.high > 0) {
        inst.high = Number(quote.high.toFixed(decimals));
      } else {
        inst.high = Math.max(inst.high, inst.price);
      }
      if (typeof quote.low === 'number' && quote.low > 0) {
        inst.low = Number(quote.low.toFixed(decimals));
      } else {
        inst.low = Math.min(inst.low, inst.price);
      }
      if (typeof quote.volume === 'number' && quote.volume > 0) {
        inst.volume = quote.volume;
      }
      if (typeof quote.lotSize === 'number' && quote.lotSize > 0) {
        inst.lotSize = quote.lotSize;
      }
      if (typeof quote.tsSec === 'number' && quote.tsSec > 0) {
        inst.lastMarketTimestamp = quote.tsSec;
      }
      updatedCount += 1;
    };

    // 1. Sync all 6 NSE/BSE Indices via parallel pure-JSON (Groww + Moneycontrol real-time comparison for exact 1s BANKNIFTY/NIFTY/SENSEX)
    const syncIndicesTask = Promise.all(
      Object.entries(GROWW_INDEX_SPECS).map(async ([sym, spec]) => {
        const inst = instruments.find((i) => i.symbol === sym);
        if (!inst) return;
        const mcId = MONEYCONTROL_INDEX_IDS[sym];
        const [grQuote, mcQuote] = await Promise.all([
          fetchGrowwIndexQuote(spec.exchange, spec.code),
          mcId ? fetchMoneycontrolIndexQuote(mcId) : Promise.resolve(null),
        ]);

        let bestQuote: LiveQuotePayload | null = grQuote;
        if (mcQuote && grQuote) {
          const mcTs = mcQuote.tsSec ?? 0;
          const grTs = grQuote.tsSec ?? 0;
          if (mcTs >= grTs) {
            bestQuote = {
              ...mcQuote,
              volume: mcQuote.volume ?? grQuote.volume,
            };
          } else {
            bestQuote = grQuote;
          }
        } else if (mcQuote) {
          bestQuote = mcQuote;
        }

        if (bestQuote) {
          applyInstrumentQuote(inst, bestQuote);
        }
      })
    );

    // 2. Sync all 12 NSE Equity Cash Stocks via pure JSON
    const syncStocksTask = Promise.all(
      Object.entries(GROWW_STOCK_CODES).map(async ([sym, code]) => {
        const inst = instruments.find((i) => i.symbol === sym);
        if (!inst) return;
        const quote = await fetchGrowwCashStockQuote(code);
        if (quote) applyInstrumentQuote(inst, quote);
      })
    );

    // 3. Sync all 18 Index & Stock Futures via pure JSON FNO live-price endpoints
    let missingFutMeta = false;
    const syncFuturesTask = Promise.all(
      EQUITY_SPOT_FUTURES_PAIRS.map(async ([spotSym, futSym]) => {
        const futInst = instruments.find((i) => i.symbol === futSym);
        if (!futInst) return;
        const meta = liveFuturesMeta.get(spotSym);
        if (meta) {
          const quote = await fetchGrowwFuturesLiveQuote(meta);
          if (quote) {
            applyInstrumentQuote(futInst, quote);
            return;
          }
          missingFutMeta = true;
        }
        const spotInst = instruments.find((i) => i.symbol === spotSym);
        if (spotInst && spotInst.price > 0 && !futInst.lastMarketTimestamp) {
          const carry = 1.0025;
          applyInstrumentQuote(futInst, {
            price: spotInst.price * carry,
            prevClose: spotInst.prevClose * carry,
            high: spotInst.high * carry,
            low: spotInst.low * carry,
            lotSize: spotInst.lotSize,
            tsSec: spotInst.lastMarketTimestamp,
          });
        }
      })
    );

    // 4. Sync Currency Derivatives (NSE-CDS INR pairs via Yahoo FX + carry-calibrated futures)
    const syncCurrencyTask = Promise.all(
      CURRENCY_SPOT_FUTURES_PAIRS.map(async ([spotSym, futSym]) => {
        const spotInst = instruments.find((i) => i.symbol === spotSym);
        const futInst = instruments.find((i) => i.symbol === futSym);
        const ySym = YAHOO_TICKERS[spotSym];
        if (!spotInst || !ySym) return;
        const yRes = await fetchYahooChart(ySym, '5d', '1d');
        const meta = yRes?.meta;
        if (!meta || typeof meta.regularMarketPrice !== 'number') return;

        // NSE-CDS JPYINR quotes per 100 JPY whereas Yahoo JPYINR=X quotes per 1 JPY
        const scale = spotSym === 'JPYINR' ? 100 : 1;
        const liveSpot = meta.regularMarketPrice * scale;
        if (spotSym === 'USDINR' && liveSpot > 0) {
          CURRENCIES.INR.rateFromUSD = Number(liveSpot.toFixed(4));
        }
        const closes = (yRes?.indicators?.quote?.[0]?.close ?? []).filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v)
        );
        const prevClose =
          (closes.length >= 2
            ? closes[closes.length - 2]
            : meta.previousClose ?? meta.chartPreviousClose ?? spotInst.prevClose / scale) * scale;

        applyInstrumentQuote(spotInst, {
          price: liveSpot,
          prevClose,
          high: typeof meta.regularMarketDayHigh === 'number' ? meta.regularMarketDayHigh * scale : undefined,
          low: typeof meta.regularMarketDayLow === 'number' ? meta.regularMarketDayLow * scale : undefined,
          volume: meta.regularMarketVolume,
          tsSec: meta.regularMarketTime,
        });

        if (futInst) {
          const nextMonthlyExp = getInstrumentExpiries(futInst, syncNow).find((e) => e.kind === 'MONTHLY');
          const daysToExp = nextMonthlyExp?.days ?? 20;
          const carry = Math.exp(0.022 * (daysToExp / 365));
          applyInstrumentQuote(futInst, {
            price: spotInst.price * carry,
            prevClose: spotInst.prevClose * carry,
            high: spotInst.high * carry,
            low: spotInst.low * carry,
            tsSec: spotInst.lastMarketTimestamp,
          });
        }
      })
    );

    // 5. Sync all 5 MCX Commodities live from Moneycontrol MCX futures feed
    const syncMcxTask = Promise.all(
      Object.entries(MCX_FEED_SPECS).map(async ([sym, spec]) => {
        const inst = instruments.find((i) => i.symbol === sym);
        if (!inst) return;

        const cachedExp = activeMcxExpiryCache.get(sym);
        const candidates = [
          ...(cachedExp && cachedExp >= todayIso ? [cachedExp] : []),
          ...spec.candidateExpiries.filter((d) => d >= todayIso && d !== cachedExp),
        ];

        for (const exp of candidates) {
          const quote = await fetchMoneycontrolMcxQuote(spec.mcSym, exp);
          if (quote) {
            activeMcxExpiryCache.set(sym, exp);
            applyInstrumentQuote(inst, {
              ...quote,
              lotSize: sym === 'MCXGOLD' ? 1 : quote.lotSize,
            });
            return;
          }
        }
      })
    );

    await Promise.all([
      syncIndicesTask,
      syncStocksTask,
      syncFuturesTask,
      syncCurrencyTask,
      syncMcxTask,
    ]);

    if (missingFutMeta) {
      refreshFuturesMetadata(true).catch(() => {});
    }

    reconcilePositionsWithMarket();
    lastMarketSyncAt = new Date().toISOString();

    if (!options?.skipBroadcast) {
      broadcastSSE('tick', {
        timestamp: lastMarketSyncAt,
        instruments: instruments.map((i) => ({
          symbol: i.symbol,
          price: i.price,
          prevClose: i.prevClose,
          change: i.change,
          changePct: i.changePct,
          high: i.high,
          low: i.low,
          volume: i.volume,
          lotSize: i.lotSize,
          marketStatus: i.marketStatus,
          lastMarketTimestamp: i.lastMarketTimestamp,
        })),
        positions: state.positions,
      });
    }

    return { updatedCount, syncedAt: lastMarketSyncAt };
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

function getIstYmd(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function getIstWeekKey(unixSec: number): string {
  const ymd = getIstYmd(unixSec);
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = (dow + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - diffToMon);
  return dt.toISOString().slice(0, 10);
}

function aggregateCandlesForTimeframe(bars: CandleBar[], targetTf: Timeframe): CandleBar[] {
  if (bars.length === 0) return [];
  const sorted = [...bars].sort((a, b) => a.time - b.time);

  const buckets = new Map<string, CandleBar>();
  const dayStartByYmd = new Map<string, number>();

  const tfStepSec: Record<Timeframe, number> = {
    '1m': 60,
    '3m': 180,
    '5m': 300,
    '10m': 600,
    '15m': 900,
    '30m': 1800,
    '1H': 3600,
    '2H': 7200,
    '3H': 10800,
    '1D': 86400,
    '1W': 604800,
    '1M': 2592000,
  };
  const stepSec = tfStepSec[targetTf];

  for (const b of sorted) {
    let key: string;
    let bucketTime = b.time;

    if (targetTf === '1W') {
      key = getIstWeekKey(b.time);
    } else if (targetTf === '1M') {
      key = getIstYmd(b.time).slice(0, 7);
    } else if (targetTf === '1D') {
      key = getIstYmd(b.time);
    } else {
      const ymd = getIstYmd(b.time);
      let dayStart = dayStartByYmd.get(ymd);
      if (dayStart === undefined) {
        dayStart = b.time;
        dayStartByYmd.set(ymd, dayStart);
      }
      const bucketIdx = Math.max(0, Math.floor((b.time - dayStart) / stepSec));
      bucketTime = dayStart + bucketIdx * stepSec;
      key = `${ymd}#${bucketIdx}`;
    }

    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        time: bucketTime,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.volume += b.volume;
    }
  }

  return Array.from(buckets.values());
}

async function fetchGrowwRawIntervalCandles(
  contractId: string,
  exchange: string,
  intervalMinutes: number,
  lookbackDays: number,
  maxRows: number
): Promise<CandleBar[] | null> {
  const endMs = Date.now();
  const startMs = endMs - lookbackDays * 86400_000;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://groww.in/v1/api/stocks_fo_data/v1/charting_service/chart/exchange/${encodeURIComponent(
      exchange
    )}/segment/FNO/${encodeURIComponent(
      contractId
    )}?endTimeInMillis=${endMs}&intervalInMinutes=${intervalMinutes}&startTimeInMillis=${startMs}`;
    const res = await fetch(url, {
      headers: LIVE_FEED_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candles?: Array<[number, number, number, number, number, number | null]>;
    };
    if (!Array.isArray(json.candles) || json.candles.length === 0) return null;
    const parsed: CandleBar[] = [];
    for (const row of json.candles.slice(-maxRows)) {
      const [time, open, high, low, close, volume] = row;
      if (
        typeof time === 'number' &&
        typeof open === 'number' &&
        typeof high === 'number' &&
        typeof low === 'number' &&
        typeof close === 'number' &&
        Number.isFinite(open) &&
        Number.isFinite(close) &&
        close > 0
      ) {
        parsed.push({
          time: normalizeEpochSec(time) ?? Math.floor(time),
          open,
          high: Math.max(high, open, close),
          low: Math.min(low, open, close),
          close,
          volume: typeof volume === 'number' && Number.isFinite(volume) ? volume : 0,
        });
      }
    }
    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchGrowwFuturesCandles(
  contractId: string,
  exchange: string,
  tf: Timeframe,
  barsCount: number,
  minBars = 10
): Promise<CandleBar[] | null> {
  const directIntervalMap: Partial<Record<Timeframe, number>> = {
    '1m': 1,
    '3m': 3,
    '5m': 5,
    '10m': 10,
    '15m': 15,
    '30m': 30,
    '1H': 60,
    '2H': 120,
    '3H': 180,
    '1D': 1440,
  };
  const lookbackDays =
    tf === '1m' || tf === '3m'
      ? 4
      : tf === '5m' || tf === '10m'
      ? 10
      : tf === '1D'
      ? 120
      : tf === '1W'
      ? 365
      : tf === '1M'
      ? 1095
      : 45;

  const directInterval = directIntervalMap[tf];
  if (directInterval) {
    const raw = await fetchGrowwRawIntervalCandles(
      contractId,
      exchange,
      directInterval,
      lookbackDays,
      barsCount
    );
    if (raw && raw.length >= minBars) return raw.slice(-barsCount);
  }

  // Fallback aggregation from base Groww intervals when exchange lacks native 3m/10m/2H/3H/1W/1M bars
  const baseCfg: Partial<Record<Timeframe, { baseMin: number; lookback: number; rawLimit: number }>> =
    {
      '3m': { baseMin: 1, lookback: 4, rawLimit: barsCount * 3 },
      '10m': { baseMin: 5, lookback: 12, rawLimit: barsCount * 2 },
      '2H': { baseMin: 60, lookback: 60, rawLimit: barsCount * 2 },
      '3H': { baseMin: 60, lookback: 90, rawLimit: barsCount * 3 },
      '1W': { baseMin: 1440, lookback: 365, rawLimit: barsCount * 5 },
      '1M': { baseMin: 1440, lookback: 1095, rawLimit: barsCount * 22 },
    };
  const aggCfg = baseCfg[tf];
  if (aggCfg) {
    const baseBars = await fetchGrowwRawIntervalCandles(
      contractId,
      exchange,
      aggCfg.baseMin,
      aggCfg.lookback,
      aggCfg.rawLimit
    );
    if (baseBars && baseBars.length > 0) {
      const aggregated = aggregateCandlesForTimeframe(baseBars, tf).slice(-barsCount);
      if (aggregated.length >= minBars) return aggregated;
    }
  }

  return null;
}

async function fetchCandlesForInstrument(
  inst: MarketInstrument,
  tf: Timeframe,
  barsCount: number
): Promise<CandleBar[]> {
  if (inst.symbol.endsWith('_FUT')) {
    const baseSym = getBaseUnderlyingSymbol(inst.symbol);
    const meta = liveFuturesMeta.get(baseSym);
    if (meta && tf !== '1D' && tf !== '1W' && tf !== '1M') {
      const growwBars = await fetchGrowwFuturesCandles(meta.contractId, meta.exchange, tf, barsCount);
      if (growwBars && growwBars.length >= 15) {
        return growwBars;
      }
    }
  }

  const ySym =
    YAHOO_TICKERS[inst.symbol] ||
    (inst.assetClass === 'STOCKS' && inst.exchange === 'NSE' ? `${inst.symbol}.NS` : undefined);
  if (ySym) {
    const map: Record<Timeframe, { range: string; interval: string; aggregateTo?: Timeframe }> = {
      '1m': { range: '2d', interval: '1m' },
      '3m': { range: '5d', interval: '1m', aggregateTo: '3m' },
      '5m': { range: '5d', interval: '5m' },
      '10m': { range: '1mo', interval: '5m', aggregateTo: '10m' },
      '15m': { range: '1mo', interval: '15m' },
      '30m': { range: '1mo', interval: '30m' },
      '1H': { range: '1mo', interval: '60m' },
      '2H': { range: '3mo', interval: '60m', aggregateTo: '2H' },
      '3H': { range: '3mo', interval: '60m', aggregateTo: '3H' },
      '1D': { range: '1y', interval: '1d' },
      '1W': { range: '5y', interval: '1wk' },
      '1M': { range: '10y', interval: '1mo' },
    };
    const cfg = map[tf];
    const result = await fetchYahooChart(ySym, cfg.range, cfg.interval);
    const ts = result?.timestamp;
    const q = result?.indicators?.quote?.[0];
    if (Array.isArray(ts) && q && Array.isArray(q.close) && ts.length >= 12) {
      let bars: CandleBar[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        const v = q.volume?.[i] ?? 0;
        if (
          typeof o === 'number' &&
          typeof h === 'number' &&
          typeof l === 'number' &&
          typeof c === 'number'
        ) {
          bars.push({
            time: ts[i],
            open: o,
            high: h,
            low: l,
            close: c,
            volume: typeof v === 'number' ? v : 0,
          });
        }
      }
      if (cfg.aggregateTo && bars.length > 0) {
        bars = aggregateCandlesForTimeframe(bars, cfg.aggregateTo);
      }
      if (bars.length >= 12) {
        const sliced = bars.slice(-barsCount);
        const lastClose = sliced[sliced.length - 1].close;
        // Scale derived contracts (e.g. MCXGOLD from GC=F, NIFTY_FUT from ^NSEI) cleanly to exact instrument closing price
        const ratio = lastClose > 0 ? inst.price / lastClose : 1;
        const decimals = inst.price < 10 ? 4 : 2;
        if (Math.abs(ratio - 1) > 0.0005) {
          return sliced.map((b) => ({
            time: b.time,
            open: Number((b.open * ratio).toFixed(decimals)),
            high: Number((b.high * ratio).toFixed(decimals)),
            low: Number((b.low * ratio).toFixed(decimals)),
            close: Number((b.close * ratio).toFixed(decimals)),
            volume: b.volume,
          }));
        }
        return sliced.map((b) => ({
          ...b,
          open: Number(b.open.toFixed(decimals)),
          high: Number(b.high.toFixed(decimals)),
          low: Number(b.low.toFixed(decimals)),
          close: Number(b.close.toFixed(decimals)),
        }));
      }
    }
  }
  return generateHistoricalCandles(inst, tf, barsCount);
}

interface OptionContractQuery {
  contractSymbol: string;
  underlying: string;
  strike: number;
  optionType: 'CE' | 'PE';
  expiry: string;
  days: number;
  fallbackLtp?: number;
}

interface ResolvedOptionContractResult {
  instrument: MarketInstrument;
  spotInst: MarketInstrument;
  growwExchange: 'NSE' | 'BSE' | null;
  isRealExchangeContract: boolean;
  iv: number;
  oi: number;
  source: 'EXCHANGE_FNO' | 'OPTION_CHAIN_BS';
}

function getOptionPriceDecimals(spotPrice: number, ltp: number): number {
  if (spotPrice < 10 || ltp < 1) return 4;
  if (spotPrice < 150 && ltp < 15) return 3;
  return 2;
}

async function fetchGrowwOptionLiveQuote(
  contractSymbol: string,
  exchange: 'NSE' | 'BSE'
): Promise<{
  ltp: number;
  prevClose: number;
  high?: number;
  low?: number;
  volume?: number;
  oi?: number;
  tsSec?: number;
} | null> {
  const d = await fetchJsonWithTimeout<{
    ltp?: number;
    close?: number;
    high?: number;
    low?: number;
    volume?: number;
    openInterest?: number;
    tsInMillis?: number;
    lastTradeTime?: number;
  }>(
    `https://groww.in/v1/api/stocks_fo_data/v1/tr_live_prices/exchange/${encodeURIComponent(
      exchange
    )}/segment/FNO/${encodeURIComponent(contractSymbol)}/latest`,
    1500
  );
  if (!d) return null;
  const ltp =
    typeof d.ltp === 'number' && d.ltp > 0
      ? d.ltp
      : typeof d.close === 'number' && d.close > 0
      ? d.close
      : null;
  if (ltp === null) return null;
  const prevClose = typeof d.close === 'number' && d.close > 0 ? d.close : ltp;
  return {
    ltp,
    prevClose,
    high: typeof d.high === 'number' && d.high > 0 ? d.high : undefined,
    low: typeof d.low === 'number' && d.low > 0 ? d.low : undefined,
    volume: typeof d.volume === 'number' && d.volume >= 0 ? d.volume : undefined,
    oi: typeof d.openInterest === 'number' && d.openInterest >= 0 ? d.openInterest : undefined,
    tsSec: normalizeEpochSec(d.tsInMillis ?? d.lastTradeTime),
  };
}

async function resolveOptionContractState(
  q: OptionContractQuery
): Promise<ResolvedOptionContractResult> {
  const rawSym = q.underlying.toUpperCase();
  const baseSym = getBaseUnderlyingSymbol(rawSym);
  const spotInst =
    instruments.find((i) => i.symbol === baseSym) ||
    instruments.find((i) => i.symbol === rawSym) ||
    instruments[0];
  const underlyingInst = instruments.find((i) => i.symbol === rawSym) || spotInst;
  const isCall = q.optionType === 'CE';

  const isBseFnO = spotInst.exchange === 'BSE' || baseSym === 'SENSEX' || baseSym === 'BANKEX';
  const isGrowwSupported = Boolean(GROWW_FNO_SLUGS[baseSym]);
  const growwExchange: 'NSE' | 'BSE' | null = isGrowwSupported
    ? isBseFnO
      ? 'BSE'
      : 'NSE'
    : null;
  const isRealExchangeContract =
    Boolean(growwExchange) && Boolean(q.contractSymbol) && !q.contractSymbol.includes('_');

  const displayExchange =
    spotInst.exchange === 'MCX'
      ? 'MCX'
      : spotInst.exchange === 'NSE-CDS'
      ? 'NSE-CDS'
      : isBseFnO
      ? 'BSE'
      : 'NFO';

  const validExpiries = getInstrumentExpiries(underlyingInst);
  const matchedExp =
    (q.expiry ? validExpiries.find((e) => e.value === q.expiry) : undefined) || validExpiries[0];
  const resolvedExpiry = q.expiry || matchedExp?.value || '01 DEC 2026';
  const resolvedDays = Math.max(1, q.days || matchedExp?.days || 2);
  const T = resolvedDays / 365;

  // 1. Direct real exchange option live quote (NSE & BSE FNO contracts)
  if (growwExchange && isRealExchangeContract) {
    const liveQuote = await fetchGrowwOptionLiveQuote(q.contractSymbol, growwExchange);
    if (liveQuote) {
      const decimals = getOptionPriceDecimals(spotInst.price, liveQuote.ltp);
      const price = Number(liveQuote.ltp.toFixed(decimals));
      const prevClose = Number(liveQuote.prevClose.toFixed(decimals));
      const change = Number((price - prevClose).toFixed(decimals));
      const changePct = Number(
        ((change / Math.max(prevClose, 0.0001)) * 100).toFixed(2)
      );
      const high = Number(
        Math.max(price, liveQuote.high ?? price).toFixed(decimals)
      );
      const low = Number(
        Math.min(price, liveQuote.low ?? price).toFixed(decimals)
      );
      const ivPct = Number(
        (
          solveImpliedVolatility(
            spotInst.price,
            q.strike,
            T,
            price,
            isCall,
            0.065,
            spotInst.volatility
          ) * 100
        ).toFixed(1)
      );
      const oi = Math.round((liveQuote.oi ?? 0) * Math.max(1, spotInst.lotSize));

      const instrument: MarketInstrument = {
        symbol: q.contractSymbol,
        name: `${underlyingInst.symbol} ${q.strike} ${q.optionType} · Exp ${resolvedExpiry}`,
        assetClass: 'FNO',
        derivativeSegment: spotInst.derivativeSegment,
        exchange: displayExchange,
        nativeCurrency: 'INR',
        basePrice: price,
        price,
        prevClose,
        change,
        changePct,
        high,
        low,
        volume: liveQuote.volume ?? 0,
        lotSize: spotInst.lotSize,
        volatility: ivPct / 100,
        hasOptions: true,
        sector: `${spotInst.symbol} Options`,
        marketStatus: spotInst.marketStatus,
        lastMarketTimestamp: liveQuote.tsSec ?? spotInst.lastMarketTimestamp,
      };
      return {
        instrument,
        spotInst,
        growwExchange,
        isRealExchangeContract: true,
        iv: ivPct,
        oi,
        source: 'EXCHANGE_FNO',
      };
    }
  }

  // 2. Live Option Chain / Synchronized Black-Scholes (MCX Commodities, NSE-CDS Currency, or fallback)
  let chainSnap: OptionChainSnapshot | null = null;
  if (isGrowwSupported) {
    chainSnap = await fetchLiveGrowwOptionChain(underlyingInst, resolvedExpiry);
  }
  if (!chainSnap) {
    chainSnap = generateOptionChain(spotInst, resolvedExpiry, resolvedDays);
  }

  const matchedRow =
    chainSnap.rows.find((r) => Math.abs(r.strike - q.strike) < 1e-6) ||
    chainSnap.rows.reduce<OptionChainRow | null>((best, r) => {
      if (!best) return r;
      return Math.abs(r.strike - q.strike) < Math.abs(best.strike - q.strike) ? r : best;
    }, null);

  const side = matchedRow ? (isCall ? matchedRow.call : matchedRow.put) : null;
  const sigma = Math.max(0.04, (side?.iv ?? spotInst.volatility * 100) / 100);
  const strike = matchedRow?.strike ?? q.strike;

  const bsAtCurr = computeBlackScholesPrice(spotInst.price, strike, T, sigma, isCall);
  const bsAtPrev = computeBlackScholesPrice(spotInst.prevClose, strike, T, sigma, isCall);
  const bsAtHigh = computeBlackScholesPrice(
    Math.max(spotInst.high, spotInst.price),
    strike,
    T,
    sigma,
    isCall
  );
  const bsAtLow = computeBlackScholesPrice(
    Math.min(spotInst.low, spotInst.price),
    strike,
    T,
    sigma,
    isCall
  );

  const rawLtp =
    side && side.ltp > 0
      ? side.ltp
      : q.fallbackLtp && q.fallbackLtp > 0
      ? q.fallbackLtp
      : bsAtCurr;
  const decimals = getOptionPriceDecimals(spotInst.price, rawLtp);
  const scaleRatio = bsAtCurr > 0 ? rawLtp / bsAtCurr : 1;

  const price = Number(rawLtp.toFixed(decimals));
  const prevClose = Number(Math.max(0.0005, bsAtPrev * scaleRatio).toFixed(decimals));
  const estHigh = Number(Math.max(price, bsAtHigh * scaleRatio, bsAtLow * scaleRatio).toFixed(decimals));
  const estLow = Number(Math.max(0.0005, Math.min(price, bsAtHigh * scaleRatio, bsAtLow * scaleRatio)).toFixed(decimals));
  const change = Number((price - prevClose).toFixed(decimals));
  const changePct = Number(((change / Math.max(prevClose, 0.0001)) * 100).toFixed(2));

  const resolvedSym =
    q.contractSymbol || side?.contractSymbol || `${underlyingInst.symbol}_${strike}_${q.optionType}`;

  const instrument: MarketInstrument = {
    symbol: resolvedSym,
    name: `${underlyingInst.symbol} ${strike} ${q.optionType} · Exp ${resolvedExpiry}`,
    assetClass: 'FNO',
    derivativeSegment: spotInst.derivativeSegment,
    exchange: displayExchange,
    nativeCurrency: 'INR',
    basePrice: price,
    price,
    prevClose,
    change,
    changePct,
    high: estHigh,
    low: estLow,
    volume: side?.volume ?? 0,
    lotSize: underlyingInst.lotSize,
    volatility: sigma,
    hasOptions: true,
    sector: `${underlyingInst.symbol} Options`,
    marketStatus: spotInst.marketStatus,
    lastMarketTimestamp: spotInst.lastMarketTimestamp,
  };

  return {
    instrument,
    spotInst,
    growwExchange,
    isRealExchangeContract: Boolean(side?.contractSymbol && !side.contractSymbol.includes('_')),
    iv: side?.iv ?? Number((sigma * 100).toFixed(1)),
    oi: side?.oi ?? 0,
    source: 'OPTION_CHAIN_BS',
  };
}

async function fetchOptionContractCandles(
  resolved: ResolvedOptionContractResult,
  strike: number,
  optionType: 'CE' | 'PE',
  daysToExpiry: number,
  tf: Timeframe,
  barsCount: number
): Promise<CandleBar[]> {
  const { instrument, spotInst, growwExchange, isRealExchangeContract } = resolved;
  const decimals = getOptionPriceDecimals(spotInst.price, instrument.price);

  if (growwExchange && isRealExchangeContract) {
    const exchangeCandles = await fetchGrowwFuturesCandles(
      instrument.symbol,
      growwExchange,
      tf,
      barsCount,
      1
    );
    if (exchangeCandles && exchangeCandles.length >= 1) {
      const copy = exchangeCandles.map((b) => ({
        time: b.time,
        open: Number(b.open.toFixed(decimals)),
        high: Number(b.high.toFixed(decimals)),
        low: Number(b.low.toFixed(decimals)),
        close: Number(b.close.toFixed(decimals)),
        volume: b.volume,
      }));
      if (spotInst.marketStatus === 'OPEN' && instrument.price > 0) {
        const last = copy[copy.length - 1];
        last.close = instrument.price;
        last.high = Math.max(last.high, instrument.price);
        last.low = Math.min(last.low, instrument.price);
      }
      return copy;
    }
  }

  // Derive historical option OHLCV bars from live underlying historical candles via Black-Scholes
  const spotBars = await fetchCandlesForInstrument(spotInst, tf, barsCount);
  const sigma = Math.max(0.04, resolved.iv / 100 || spotInst.volatility);
  const isCall = optionType === 'CE';
  const baseT = Math.max(daysToExpiry, 1) / 365;
  const theoNow = computeBlackScholesPrice(
    spotBars[spotBars.length - 1]?.close || spotInst.price,
    strike,
    baseT,
    sigma,
    isCall
  );
  const anchorRatio =
    theoNow > 0 && instrument.price > 0
      ? Math.max(0.35, Math.min(2.8, instrument.price / theoNow))
      : 1;

  const n = spotBars.length;
  const mapped: CandleBar[] = spotBars.map((b, idx) => {
    const stepDaysBack = ((n - 1 - idx) * (tf === '1D' ? 1 : tf === '1H' ? 1 / 6 : 1 / 48));
    const barT = Math.max(1 / 365, baseT + stepDaysBack / 365);
    const oRaw = computeBlackScholesPrice(b.open, strike, barT, sigma, isCall) * anchorRatio;
    const hRaw = computeBlackScholesPrice(b.high, strike, barT, sigma, isCall) * anchorRatio;
    const lRaw = computeBlackScholesPrice(b.low, strike, barT, sigma, isCall) * anchorRatio;
    const cRaw = computeBlackScholesPrice(b.close, strike, barT, sigma, isCall) * anchorRatio;
    const open = Number(oRaw.toFixed(decimals));
    const close = Number(cRaw.toFixed(decimals));
    const high = Number(Math.max(open, close, hRaw, lRaw).toFixed(decimals));
    const low = Number(Math.min(open, close, hRaw, lRaw).toFixed(decimals));
    return {
      time: b.time,
      open,
      high,
      low,
      close,
      volume: Math.max(0, Math.round((b.volume || 100) * 0.12)),
    };
  });

  if (mapped.length > 0 && instrument.price > 0) {
    const last = mapped[mapped.length - 1];
    last.close = instrument.price;
    last.high = Math.max(last.high, instrument.price);
    last.low = Math.min(last.low, instrument.price);
  }
  return mapped;
}

reconcilePositionsWithMarket();

// India market news feed across NSE/BSE indices, stocks, MCX bullion/energy, and F&O
const GLOBAL_NEWS: NewsArticle[] = [
  {
    id: 'news-1',
    title: 'MCX Gold & Silver Trade Active in Evening Session as Bullion Desks Reprice Spot Basis',
    source: 'Mint Commodities Wire',
    publishedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
    category: 'GOLD_SILVER',
    relatedSymbols: ['MCXGOLD', 'MCXSILVER'],
    summary:
      'MCX Gold futures hold near ₹1,22,561/10g and MCX Silver near ₹1,48,050/kg during evening commodity trading while NSE/BSE cash desks observe market holiday.',
    baselineSentiment: 'BEARISH',
  },
  {
    id: 'news-2',
    title: 'NIFTY 50 & BANKNIFTY Lead Institutional Long Positioning Ahead of Weekly F&O Expiry',
    source: 'ET Markets Desk',
    publishedAt: new Date(Date.now() - 25 * 60_000).toISOString(),
    category: 'FNO',
    relatedSymbols: ['NIFTY50', 'BANKNIFTY', 'FINNIFTY', 'NIFTY_FUT', 'RELIANCE'],
    summary:
      'Indian benchmark indices closed strongly led by banking heavyweights HDFC Bank and ICICI Bank as NIFTY option writers shifted puts higher.',
    baselineSentiment: 'BULLISH',
  },
  {
    id: 'news-3',
    title: 'IT Heavyweights TCS & Infosys Stabilize as NSE Tech Basket Sees Selective Institutional Buying',
    source: 'Business Standard Markets',
    publishedAt: new Date(Date.now() - 38 * 60_000).toISOString(),
    category: 'STOCKS',
    relatedSymbols: ['TCS', 'INFY', 'RELIANCE', 'LT'],
    summary:
      'Domestic mutual funds added exposure across large-cap IT and capital goods counters while rupee stability cushioned export-oriented margins.',
    baselineSentiment: 'BULLISH',
  },
  {
    id: 'news-4',
    title: 'Private & PSU Banking Leaders Lift BANKEX & BANKNIFTY Breadth Across NSE & BSE',
    source: 'Moneycontrol Pro',
    publishedAt: new Date(Date.now() - 55 * 60_000).toISOString(),
    category: 'INDICES',
    relatedSymbols: ['BANKNIFTY', 'BANKEX', 'HDFCBANK', 'ICICIBANK', 'AXISBANK', 'SBIN'],
    summary:
      'Credit growth momentum and steady asset quality helped Axis Bank, ICICI Bank, and SBI drive multi-session outperformance in banking benchmarks.',
    baselineSentiment: 'BULLISH',
  },
  {
    id: 'news-5',
    title: 'SENSEX & MIDCPNIFTY Hold Key Support Levels With Steady Domestic SIP Inflows',
    source: 'CNBC-TV18 Research',
    publishedAt: new Date(Date.now() - 78 * 60_000).toISOString(),
    category: 'INDICES',
    relatedSymbols: ['SENSEX', 'MIDCPNIFTY', 'NIFTY50', 'ITC', 'TATAMOTORS'],
    summary:
      'Midcap select constituents and consumption stocks attracted sustained domestic institutional participation heading into monthly rollover week.',
    baselineSentiment: 'NEUTRAL',
  },
  {
    id: 'news-6',
    title: 'MCX Crude Oil, Natural Gas & USD/INR Volatility Guide Domestic Energy & Currency Desks',
    source: 'Cogencis India Wire',
    publishedAt: new Date(Date.now() - 102 * 60_000).toISOString(),
    category: 'MACRO',
    relatedSymbols: ['MCXCRUDEOIL', 'MCXNATGAS', 'MCXCOPPER', 'USDINR'],
    summary:
      'Refining and downstream names track softer MCX Crude Oil futures around ₹7,730/bbl alongside range-bound USD/INR near 92.67 on NSE-CDS.',
    baselineSentiment: 'NEUTRAL',
  },
];

// SSE Subscribers
const sseClients = new Set<Response>();

function broadcastSSE(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Live Market Stream + Auto-Algo Execution Tick Loop (strictly anchored to real synced 1s market prices)
let tickCount = 0;
function runMarketTickLifecycle(timestampIso?: string): void {
  tickCount += 1;
  const now = new Date();
  const nowIso = timestampIso || now.toISOString();

  for (const inst of instruments) {
    const open = isExchangeOpen(inst.exchange, now, syncedHolidays);
    inst.marketStatus = open ? 'OPEN' : 'CLOSED';
  }

  reconcilePositionsWithMarket();

  // Evaluate Price & Volatility Alerts
  for (const alert of state.alerts) {
    if (!alert.active) continue;
    const inst = instruments.find((i) => i.symbol === alert.symbol);
    if (!inst || inst.marketStatus !== 'OPEN') continue;
    let hit = false;
    if (alert.condition === 'PRICE_ABOVE' && inst.price >= alert.threshold) hit = true;
    if (alert.condition === 'PRICE_BELOW' && inst.price <= alert.threshold) hit = true;
    if (alert.condition === 'PCT_MOVE_ABOVE' && Math.abs(inst.changePct) >= alert.threshold) hit = true;

    if (hit) {
      alert.active = false;
      alert.triggeredAt = nowIso;
      const notif: TriggeredNotification = {
        id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title: `Market Alert Triggered: ${inst.symbol}`,
        message: `${inst.name} reached ${inst.price} (${inst.changePct >= 0 ? '+' : ''}${inst.changePct}%).`,
        symbol: inst.symbol,
        severity: 'WARNING',
        timestamp: nowIso,
        read: false,
      };
      state.notifications.unshift(notif);
      if (state.notifications.length > 50) state.notifications.pop();
      broadcastSSE('alert', notif);
      savePersistedState(state);
    }
  }

  // 1) Evaluate ongoing OPEN algoTrades on OPEN exchanges for trailing stop, SL hit, or TP exit
  let algoStateMutated = false;
  for (const trade of state.algoTrades) {
    if (trade.status !== 'OPEN') continue;
    const inst = instruments.find((i) => i.symbol === trade.symbol);
    if (!inst || inst.marketStatus !== 'OPEN') continue;

    const strat = state.strategies.find((s) => s.id === trade.strategyId);
    const trailFrac = Math.max(0.002, (strat?.trailingStopPct ?? 0.45) / 100);

    // Advance trailing stop only in favorable direction
    if (trade.side === 'LONG' && inst.price > trade.entryPrice * 1.0035) {
      const candidateTrail = roundInstPrice(inst.price * (1 - trailFrac));
      if (candidateTrail > trade.trailingStopPrice) {
        trade.trailingStopPrice = candidateTrail;
        algoStateMutated = true;
      }
    } else if (trade.side === 'SHORT' && inst.price < trade.entryPrice * 0.9965) {
      const candidateTrail = roundInstPrice(inst.price * (1 + trailFrac));
      if (candidateTrail < trade.trailingStopPrice) {
        trade.trailingStopPrice = candidateTrail;
        algoStateMutated = true;
      }
    }

    let exitReason: AlgoTradeRecord['exitReason'] | null = null;
    let stopLossHit = false;

    if (trade.side === 'LONG') {
      if (inst.price <= trade.stopLossPrice) {
        exitReason = 'STOP_LOSS_HIT';
        stopLossHit = true;
      } else if (inst.price >= trade.takeProfitPrice) {
        exitReason = 'TAKE_PROFIT';
      } else if (
        strat?.profitLockEnabled !== false &&
        trade.trailingStopPrice > trade.entryPrice &&
        inst.price <= trade.trailingStopPrice
      ) {
        exitReason = 'TRAILING_LOCK';
      }
    } else {
      if (inst.price >= trade.stopLossPrice) {
        exitReason = 'STOP_LOSS_HIT';
        stopLossHit = true;
      } else if (inst.price <= trade.takeProfitPrice) {
        exitReason = 'TAKE_PROFIT';
      } else if (
        strat?.profitLockEnabled !== false &&
        trade.trailingStopPrice < trade.entryPrice &&
        inst.price >= trade.trailingStopPrice
      ) {
        exitReason = 'TRAILING_LOCK';
      }
    }

    if (exitReason) {
      const exitPrice = inst.price;
      const feesUSD = getFlatBrokerageUSD();
      const diff = trade.side === 'LONG' ? exitPrice - trade.entryPrice : trade.entryPrice - exitPrice;
      const realizedPnlUSD = Number((toUSD(diff * trade.quantity, trade.nativeCurrency) - feesUSD).toFixed(2));
      const returnPct = Number(((diff / Math.max(trade.entryPrice, 1)) * 100).toFixed(2));

      trade.status = 'CLOSED';
      trade.exitTime = nowIso;
      trade.exitPrice = exitPrice;
      trade.currentPrice = exitPrice;
      trade.stopLossHit = stopLossHit;
      trade.exitReason = exitReason;
      trade.realizedPnlUSD = realizedPnlUSD;
      trade.unrealizedPnlUSD = 0;
      trade.unrealizedPnlPct = returnPct;
      algoStateMutated = true;

      const exitSide: 'BUY' | 'SELL' = trade.side === 'LONG' ? 'SELL' : 'BUY';
      const usdVal = toUSD(exitPrice * trade.quantity, trade.nativeCurrency);
      const fill: ExecutionFill = {
        id: nextUniqueOrderId(),
        timestamp: nowIso,
        symbol: inst.symbol,
        assetClass: inst.assetClass,
        side: exitSide,
        orderType: 'ALGO_AUTO',
        quantity: trade.quantity,
        fillPrice: exitPrice,
        nativeCurrency: inst.nativeCurrency,
        usdValue: Number(usdVal.toFixed(2)),
        slippageBps: Number((0.4 + Math.random() * 0.7).toFixed(1)),
        feesUSD,
        realizedPnlUSD,
        strategyId: trade.strategyId,
        strategyName: trade.strategyName,
        latencyMs: Math.floor(6 + Math.random() * 10),
        status: 'FILLED',
        tradeId: trade.id,
        entryTime: trade.entryTime,
        entryPrice: trade.entryPrice,
        exitTime: nowIso,
        exitPrice,
        stopLossPrice: trade.stopLossPrice,
        takeProfitPrice: trade.takeProfitPrice,
        stopLossHit,
        exitReason,
      };

      if (strat) {
        strat.tradesCount += 1;
        strat.realizedPnlUSD = Number((strat.realizedPnlUSD + realizedPnlUSD).toFixed(2));
        strat.lastSignal = exitSide;
        strat.lastSignalAt = nowIso;
        if (realizedPnlUSD > 0) {
          strat.winRate = Number(Math.min(96, strat.winRate * 0.96 + 100 * 0.04).toFixed(1));
        } else {
          strat.winRate = Number(Math.max(40, strat.winRate * 0.96).toFixed(1));
        }
      }

      const notif: TriggeredNotification = {
        id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title: stopLossHit
          ? `Algo Stop Loss Hit: ${trade.symbol}`
          : `Algo Target Closed: ${trade.symbol}`,
        message: `${trade.strategyName} (${trade.side}) exited @ ${exitPrice} (${exitReason.replace(/_/g, ' ')}).`,
        symbol: trade.symbol,
        severity: stopLossHit ? 'CRITICAL' : 'NOMINAL',
        timestamp: nowIso,
        read: false,
      };
      state.notifications.unshift(notif);
      if (state.notifications.length > 50) state.notifications.pop();

      state.fills.unshift(fill);
      if (state.fills.length > 250) state.fills.pop();
      broadcastSSE('fill', { fill, strategy: strat });
      broadcastSSE('alert', notif);
      broadcastSSE('algoTrade', { event: 'CLOSED', trade, strategy: strat });
    }
  }

  // 2) Automated Algo Strategy Signal Entry (only on OPEN exchanges, ~12s cadence)
  if (tickCount % 12 === 0) {
    const openTrades = state.algoTrades.filter((t) => t.status === 'OPEN');
    const openSymbols = new Set(openTrades.map((t) => t.symbol));
    const activeStrategies = state.strategies.filter((s) => {
      if (s.status !== 'ACTIVE') return false;
      const inst = instruments.find((i) => i.symbol === s.symbol);
      return inst?.marketStatus === 'OPEN';
    });
    const candidates = activeStrategies.filter((s) => !openSymbols.has(s.symbol));
    const pool = candidates.length > 0 ? candidates : openTrades.length < 6 ? activeStrategies : [];

    if (pool.length > 0 && openTrades.length < 6) {
      const strat = pool[Math.floor(Math.random() * pool.length)];
      const rawInst = instruments.find((i) => i.symbol === strat.symbol);
      const execSym =
        rawInst && isNonTradableSpotIndex(rawInst) ? getFuturesSymbol(rawInst.symbol) : strat.symbol;
      const inst = instruments.find((i) => i.symbol === execSym) || rawInst;
      if (inst && !isNonTradableSpotIndex(inst) && inst.marketStatus === 'OPEN') {
        const tradeSide: 'LONG' | 'SHORT' = inst.changePct >= 0 ? 'LONG' : 'SHORT';
        const orderSide: 'BUY' | 'SELL' = tradeSide === 'LONG' ? 'BUY' : 'SELL';
        const entryPrice = inst.price;
        const slFrac = Math.max(0.0025, strat.stopLossPct / 100);
        const tpFrac = Math.max(0.005, strat.takeProfitPct / 100);
        const trailFrac = Math.max(0.002, strat.trailingStopPct / 100);
        const stopLossPrice = roundInstPrice(
          tradeSide === 'LONG' ? entryPrice * (1 - slFrac) : entryPrice * (1 + slFrac)
        );
        const takeProfitPrice = roundInstPrice(
          tradeSide === 'LONG' ? entryPrice * (1 + tpFrac) : entryPrice * (1 - tpFrac)
        );
        const trailingStopPrice = roundInstPrice(
          tradeSide === 'LONG' ? entryPrice * (1 - trailFrac) : entryPrice * (1 + trailFrac)
        );
        const zones = computeZonesForTrade(tradeSide, entryPrice, strat.stopLossPct, strat.takeProfitPct);
        const feesUSD = getFlatBrokerageUSD();
        const usdVal = toUSD(entryPrice * strat.positionSize, inst.nativeCurrency);

        const newTrade: AlgoTradeRecord = {
          id: nextUniqueTradeId(),
          strategyId: strat.id,
          strategyName: strat.name,
          symbol: inst.symbol,
          assetClass: inst.assetClass,
          side: tradeSide,
          status: 'OPEN',
          quantity: strat.positionSize,
          nativeCurrency: inst.nativeCurrency,
          entryTime: nowIso,
          entryPrice,
          currentPrice: entryPrice,
          exitTime: null,
          exitPrice: null,
          stopLossPrice,
          takeProfitPrice,
          trailingStopPrice,
          stopLossHit: false,
          exitReason: 'ONGOING',
          realizedPnlUSD: 0,
          unrealizedPnlUSD: Number((-feesUSD).toFixed(2)),
          unrealizedPnlPct: 0,
          ...zones,
        };

        const fill: ExecutionFill = {
          id: nextUniqueOrderId(),
          timestamp: nowIso,
          symbol: inst.symbol,
          assetClass: inst.assetClass,
          side: orderSide,
          orderType: 'ALGO_AUTO',
          quantity: strat.positionSize,
          fillPrice: entryPrice,
          nativeCurrency: inst.nativeCurrency,
          usdValue: Number(usdVal.toFixed(2)),
          slippageBps: Number((0.4 + Math.random() * 0.7).toFixed(1)),
          feesUSD,
          realizedPnlUSD: Number((-feesUSD).toFixed(2)),
          strategyId: strat.id,
          strategyName: strat.name,
          latencyMs: Math.floor(7 + Math.random() * 10),
          status: 'FILLED',
          tradeId: newTrade.id,
          entryTime: nowIso,
          entryPrice,
          exitTime: null,
          exitPrice: null,
          stopLossPrice,
          takeProfitPrice,
          stopLossHit: false,
          exitReason: 'ONGOING',
        };

        state.algoTrades.unshift(newTrade);
        if (state.algoTrades.length > 80) state.algoTrades.pop();

        strat.tradesCount += 1;
        strat.lastSignal = orderSide;
        strat.lastSignalAt = nowIso;

        const notif: TriggeredNotification = {
          id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          title: `Algo Trade Started: ${inst.symbol}`,
          message: `${strat.name} entered ${tradeSide} @ ${entryPrice} (SL ${stopLossPrice}, TP ${takeProfitPrice}).`,
          symbol: inst.symbol,
          severity: 'NOMINAL',
          timestamp: nowIso,
          read: false,
        };
        state.notifications.unshift(notif);
        if (state.notifications.length > 50) state.notifications.pop();

        state.fills.unshift(fill);
        if (state.fills.length > 250) state.fills.pop();
        algoStateMutated = true;
        broadcastSSE('fill', { fill, strategy: strat });
        broadcastSSE('alert', notif);
        broadcastSSE('algoTrade', { event: 'OPENED', trade: newTrade, strategy: strat });
      }
    }
  }

  if (algoStateMutated) {
    savePersistedState(state);
  }

  broadcastSSE('tick', {
    timestamp: nowIso,
    instruments: instruments.map((i) => ({
      symbol: i.symbol,
      price: i.price,
      prevClose: i.prevClose,
      change: i.change,
      changePct: i.changePct,
      high: i.high,
      low: i.low,
      volume: i.volume,
      lotSize: i.lotSize,
      marketStatus: i.marketStatus,
      lastMarketTimestamp: i.lastMarketTimestamp,
    })),
    positions: state.positions,
    algoTrades: state.algoTrades.slice(0, 40),
  });
}

// Auth helper middleware for Vault / Protected Security Routes
function requireVaultSessionIfClaimed(req: Request, res: Response, next: NextFunction): void {
  if (!state.security.passphraseHash) {
    // Passphrase not yet claimed; allow inline exploration or prompt user to claim
    next();
    return;
  }
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Vault authentication required. Please unlock your session.' });
    return;
  }
  const token = auth.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload || payload.unlocked !== true) {
    res.status(401).json({ error: 'Invalid or expired session token. Unlock vault to continue.' });
    return;
  }
  if (state.security.totpEnabled && payload.totpVerified !== true) {
    res.status(401).json({ error: 'Two-factor authentication code verification required.' });
    return;
  }
  next();
}

function sanitizeCSVCell(val: string | number): string {
  const s = String(val);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  if (/[",\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // SSE Market Stream
  app.get('/api/stream/market', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(
      `event: snapshot\ndata: ${JSON.stringify({
        instruments,
        positions: state.positions,
        strategies: state.strategies,
        algoTrades: state.algoTrades,
      })}\n\n`
    );

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // Full Terminal Snapshot
  app.get('/api/terminal/snapshot', (_req, res) => {
    res.json({
      instruments,
      strategies: state.strategies,
      algoTrades: state.algoTrades,
      fills: state.fills,
      positions: state.positions,
      alerts: state.alerts,
      notifications: state.notifications,
      sync: state.sync,
      news: GLOBAL_NEWS,
      marketsStatus: buildGlobalMarketsSnapshot(new Date()),
    });
  });

  // Live Algo Trades (Ongoing & Closed)
  app.get('/api/algo-trades', (_req, res) => {
    res.json({ algoTrades: state.algoTrades });
  });

  // Close an Ongoing Algo Trade Manually at Live Price
  app.post('/api/algo-trades/:id/close', (req, res) => {
    const trade = state.algoTrades.find((t) => t.id === req.params.id);
    if (!trade) {
      res.status(404).json({ error: 'Algo trade not found' });
      return;
    }
    if (trade.status === 'CLOSED') {
      res.json({ trade });
      return;
    }
    const inst = instruments.find((i) => i.symbol === trade.symbol);
    const exitPrice = inst ? inst.price : trade.currentPrice;
    const nowIso = new Date().toISOString();
    const feesUSD = getFlatBrokerageUSD();
    const diff = trade.side === 'LONG' ? exitPrice - trade.entryPrice : trade.entryPrice - exitPrice;
    const realizedPnlUSD = Number((toUSD(diff * trade.quantity, trade.nativeCurrency) - feesUSD).toFixed(2));
    const returnPct = Number(((diff / Math.max(trade.entryPrice, 1)) * 100).toFixed(2));

    trade.status = 'CLOSED';
    trade.exitTime = nowIso;
    trade.exitPrice = exitPrice;
    trade.currentPrice = exitPrice;
    trade.stopLossHit = false;
    trade.exitReason = 'MANUAL_CLOSE';
    trade.realizedPnlUSD = realizedPnlUSD;
    trade.unrealizedPnlUSD = 0;
    trade.unrealizedPnlPct = returnPct;

    const exitSide: 'BUY' | 'SELL' = trade.side === 'LONG' ? 'SELL' : 'BUY';
    const usdVal = toUSD(exitPrice * trade.quantity, trade.nativeCurrency);
    const fill: ExecutionFill = {
      id: nextUniqueOrderId(),
      timestamp: nowIso,
      symbol: trade.symbol,
      assetClass: trade.assetClass,
      side: exitSide,
      orderType: 'ALGO_AUTO',
      quantity: trade.quantity,
      fillPrice: exitPrice,
      nativeCurrency: trade.nativeCurrency,
      usdValue: Number(usdVal.toFixed(2)),
      slippageBps: 0.4,
      feesUSD,
      realizedPnlUSD,
      strategyId: trade.strategyId,
      strategyName: trade.strategyName,
      latencyMs: 8,
      status: 'FILLED',
      tradeId: trade.id,
      entryTime: trade.entryTime,
      entryPrice: trade.entryPrice,
      exitTime: nowIso,
      exitPrice,
      stopLossPrice: trade.stopLossPrice,
      takeProfitPrice: trade.takeProfitPrice,
      stopLossHit: false,
      exitReason: 'MANUAL_CLOSE',
    };

    const strat = state.strategies.find((s) => s.id === trade.strategyId);
    if (strat) {
      strat.tradesCount += 1;
      strat.realizedPnlUSD = Number((strat.realizedPnlUSD + realizedPnlUSD).toFixed(2));
      strat.lastSignal = exitSide;
      strat.lastSignalAt = nowIso;
    }

    state.fills.unshift(fill);
    if (state.fills.length > 250) state.fills.pop();
    savePersistedState(state);
    broadcastSSE('fill', { fill, strategy: strat });
    broadcastSSE('algoTrade', { event: 'CLOSED', trade, strategy: strat });
    res.json({ trade, fill });
  });

  // Trigger Immediate Algo Trade Signal for a Strategy (for instant execution inspection)
  app.post('/api/algo-trades/trigger', (req, res) => {
    const { strategyId, symbol } = (req.body || {}) as { strategyId?: string; symbol?: string };
    const strat =
      (strategyId && state.strategies.find((s) => s.id === strategyId)) ||
      (symbol && state.strategies.find((s) => s.symbol === symbol.toUpperCase())) ||
      state.strategies.find((s) => s.status === 'ACTIVE') ||
      state.strategies[0];
    const requestedSym = (symbol || strat?.symbol || 'MCXGOLD').toUpperCase();
    const targetSym = isNonTradableSpotIndex(requestedSym)
      ? getFuturesSymbol(requestedSym)
      : requestedSym;
    const inst = instruments.find((i) => i.symbol === targetSym) || instruments[0];
    const nowIso = new Date().toISOString();
    const tradeSide: 'LONG' | 'SHORT' = inst.changePct >= 0 ? 'LONG' : 'SHORT';
    const orderSide: 'BUY' | 'SELL' = tradeSide === 'LONG' ? 'BUY' : 'SELL';
    const slPct = strat?.stopLossPct ?? 0.8;
    const tpPct = strat?.takeProfitPct ?? 2.2;
    const trailPct = strat?.trailingStopPct ?? 0.45;
    const entryPrice = inst.price;
    const stopLossPrice = roundInstPrice(
      tradeSide === 'LONG' ? entryPrice * (1 - slPct / 100) : entryPrice * (1 + slPct / 100)
    );
    const takeProfitPrice = roundInstPrice(
      tradeSide === 'LONG' ? entryPrice * (1 + tpPct / 100) : entryPrice * (1 - tpPct / 100)
    );
    const trailingStopPrice = roundInstPrice(
      tradeSide === 'LONG' ? entryPrice * (1 - trailPct / 100) : entryPrice * (1 + trailPct / 100)
    );
    const zones = computeZonesForTrade(tradeSide, entryPrice, slPct, tpPct);
    const qty = strat?.positionSize ?? inst.lotSize ?? 1;
    const feesUSD = getFlatBrokerageUSD();
    const usdVal = toUSD(entryPrice * qty, inst.nativeCurrency);

    const trade: AlgoTradeRecord = {
      id: nextUniqueTradeId(),
      strategyId: strat?.id ?? 'strat-custom',
      strategyName: strat?.name ?? `${inst.symbol} Quant Signal`,
      symbol: inst.symbol,
      assetClass: inst.assetClass,
      side: tradeSide,
      status: 'OPEN',
      quantity: qty,
      nativeCurrency: inst.nativeCurrency,
      entryTime: nowIso,
      entryPrice,
      currentPrice: entryPrice,
      exitTime: null,
      exitPrice: null,
      stopLossPrice,
      takeProfitPrice,
      trailingStopPrice,
      stopLossHit: false,
      exitReason: 'ONGOING',
      realizedPnlUSD: 0,
      unrealizedPnlUSD: Number((-feesUSD).toFixed(2)),
      unrealizedPnlPct: 0,
      ...zones,
    };

    const fill: ExecutionFill = {
      id: nextUniqueOrderId(),
      timestamp: nowIso,
      symbol: inst.symbol,
      assetClass: inst.assetClass,
      side: orderSide,
      orderType: 'ALGO_AUTO',
      quantity: qty,
      fillPrice: entryPrice,
      nativeCurrency: inst.nativeCurrency,
      usdValue: Number(usdVal.toFixed(2)),
      slippageBps: 0.4,
      feesUSD,
      realizedPnlUSD: Number((-feesUSD).toFixed(2)),
      strategyId: trade.strategyId,
      strategyName: trade.strategyName,
      latencyMs: 7,
      status: 'FILLED',
      tradeId: trade.id,
      entryTime: nowIso,
      entryPrice,
      exitTime: null,
      exitPrice: null,
      stopLossPrice,
      takeProfitPrice,
      stopLossHit: false,
      exitReason: 'ONGOING',
    };

    state.algoTrades.unshift(trade);
    if (state.algoTrades.length > 80) state.algoTrades.pop();
    if (strat) {
      strat.tradesCount += 1;
      strat.lastSignal = orderSide;
      strat.lastSignalAt = nowIso;
    }

    const notif: TriggeredNotification = {
      id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: `Algo Trade Started: ${inst.symbol}`,
      message: `${trade.strategyName} entered ${tradeSide} @ ${entryPrice} (SL ${stopLossPrice}, TP ${takeProfitPrice}).`,
      symbol: inst.symbol,
      severity: 'NOMINAL',
      timestamp: nowIso,
      read: false,
    };
    state.notifications.unshift(notif);
    if (state.notifications.length > 50) state.notifications.pop();

    state.fills.unshift(fill);
    if (state.fills.length > 250) state.fills.pop();
    savePersistedState(state);
    broadcastSSE('fill', { fill, strategy: strat });
    broadcastSSE('alert', notif);
    broadcastSSE('algoTrade', { event: 'OPENED', trade, strategy: strat });
    res.status(201).json({ trade, fill });
  });

  // SEBI Active & Upcoming Regulatory Rules Feed (Autonomous Live Sync)
  app.get('/api/sebi/rules', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const snap = await getLiveSebiRulesSnapshot(refresh);
      res.json(snap);
    } catch {
      res.json({
        rules: SEBI_RULES_CATALOG,
        benchmarks: MAIN_BENCHMARK_INDICES_META,
        policy: {
          spotIndexDirectTradingAllowed: false,
          flatBrokerageINR: 20,
          maxRetailOpsPerSec: 10,
          minFnoNotionalINR: 1_500_000,
          weeklyExpiryBenchmarks: ['NIFTY50', 'SENSEX'],
          monthlyOnlyIndices: ['BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'BANKEX'],
        },
        autoSync: {
          enabled: true,
          mode: 'AUTONOMOUS_NO_CONFIRMATION',
          lastSyncedAt: new Date().toISOString(),
          nextSyncAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          sources: ['Built-in SEBI / NSE / BSE Rulebook'],
          autoDetectedCount: 0,
        },
      });
    }
  });

  // Live Indian IPO Feed (Ongoing, Upcoming & Launched/Listed from Web)
  app.get('/api/ipo/feed', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const feed = await getLiveIpoFeed(refresh);
      res.json(feed);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch live web IPO feed',
      });
    }
  });

  // Deep IPO Details (Company, Financials, Category Subscription, Schedule, RHP/RTA, Pros/Cons, FAQs)
  app.get('/api/ipo/detail/:slug', async (req, res) => {
    try {
      const slug = req.params.slug;
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const detail = await getLiveIpoDetail(slug, refresh);
      if (!detail) {
        res.status(404).json({ error: `IPO detail not found for ${slug}` });
        return;
      }
      res.json(detail);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch IPO detail from web',
      });
    }
  });

  // Live Institutional FII / DII Cash & F&O Activity Feed
  app.get('/api/fii-dii', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const snapshot = await getLiveFiiDiiData(refresh);
      res.json(snapshot);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch live FII/DII data',
      });
    }
  });

  // Deep Institutional Derivatives Participant Matrix, Bulk/Block Deals, F&O Strike Supply/Demand & MCX Commodities
  app.get('/api/fii-dii/deep', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const snapshot = await getInstitutionalDeepSnapshot(refresh);
      res.json(snapshot);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch deep institutional flow data',
      });
    }
  });

  // Strike-by-Strike Supply & Demand Zone Detail for Any Index or NSE F&O Stock
  app.get('/api/fii-dii/symbol/:symbol', async (req, res) => {
    try {
      const symbol = req.params.symbol;
      const expiry = req.query.expiry ? String(req.query.expiry) : undefined;
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const detail = await getUnderlyingSupplyDemandDetail(symbol, expiry, refresh);
      if (!detail) {
        res.status(404).json({ error: `No institutional F&O or bulk/block deal data found for ${symbol}` });
        return;
      }
      res.json(detail);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load strike-level institutional flow',
      });
    }
  });

  // Global Markets Open/Close & Holiday Calendar Status
  app.get('/api/markets/status', (_req, res) => {
    res.json(buildGlobalMarketsSnapshot(new Date()));
  });

  // Sync Worldwide Country & Exchange Holiday Calendars
  app.post('/api/markets/holidays/sync', async (_req, res) => {
    const snapshot = await syncHolidayCalendar();
    broadcastSSE('tick', {
      timestamp: snapshot.generatedAt,
      instruments: instruments.map((i) => ({
        symbol: i.symbol,
        price: i.price,
        prevClose: i.prevClose,
        change: i.change,
        changePct: i.changePct,
        high: i.high,
        low: i.low,
        volume: i.volume,
        marketStatus: i.marketStatus,
        lastMarketTimestamp: i.lastMarketTimestamp,
      })),
      positions: state.positions,
    });
    res.json(snapshot);
  });

  // Manual Live/Closing Market Quote Sync
  app.post('/api/market/sync', async (_req, res) => {
    const syncInfo = await syncLiveMarketData();
    res.json({
      ...syncInfo,
      instruments,
      positions: state.positions,
      marketsStatus: buildGlobalMarketsSnapshot(new Date()),
    });
  });

  // Historical OHLCV Candles (Real Exchange Data with Fallback)
  app.get('/api/market/history', async (req, res) => {
    const symbol = String(req.query.symbol || 'NIFTY50').toUpperCase();
    const timeframe = (String(req.query.timeframe || '15m') as Timeframe) || '15m';
    const barsCount = Math.min(500, Math.max(40, Number(req.query.bars || 140)));

    const inst = instruments.find((i) => i.symbol === symbol);
    if (!inst) {
      res.status(404).json({ error: `Instrument ${symbol} not found` });
      return;
    }
    const validTf: Timeframe[] = ALL_TIMEFRAMES;
    const tf = validTf.includes(timeframe) ? timeframe : '15m';
    const candles = await fetchCandlesForInstrument(inst, tf, barsCount);
    res.json({ instrument: inst, timeframe: tf, candles });
  });

  // Dynamically ensure any stock picked from Liquidity Stream Convergence is registered for live charting
  app.post('/api/market/register-instrument', (req, res) => {
    const body = req.body as Partial<MarketInstrument>;
    const symbol = String(body.symbol || '').toUpperCase().trim();
    if (!symbol) {
      res.status(400).json({ error: 'Symbol is required.' });
      return;
    }
    const existing = instruments.find((i) => i.symbol === symbol);
    if (existing) {
      res.json({ instrument: existing });
      return;
    }
    const price = Number(body.price);
    const prevClose = Number(body.prevClose) || price;
    if (!Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'Valid positive price is required.' });
      return;
    }
    const change = Number((price - prevClose).toFixed(2));
    const changePct = prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0;
    const created: MarketInstrument = {
      symbol,
      name: String(body.name || symbol),
      assetClass: 'STOCKS',
      derivativeSegment: 'EQUITY_STOCK',
      contractType: 'SPOT',
      exchange: String(body.exchange || 'NSE'),
      nativeCurrency: 'INR',
      basePrice: price,
      price,
      prevClose,
      change,
      changePct,
      high: Number(body.high) || price,
      low: Number(body.low) || price,
      volume: Math.max(1000, Number(body.volume) || 100000),
      lotSize: 1,
      volatility: 0.22,
      hasOptions: true,
      sector: String(body.sector || 'NSE Equities'),
      marketStatus: isExchangeOpen('NSE', new Date(), syncedHolidays) ? 'OPEN' : 'CLOSED',
    };
    instruments.push(created);
    res.json({ instrument: created });
  });

  // Live Sector Liquidity Stream, Sankey Convergence & Order Block Scanner across ALL Trades
  app.get('/api/market/liquidity-stream', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const snapshot = await getLiquidityConvergenceSnapshot({
        instruments,
        algoTrades: state.algoTrades,
        forceRefresh: refresh,
      });
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to fetch liquidity stream convergence',
      });
    }
  });

  // F&O Option Chain (live NSE/BSE option chain premiums & OI with synchronized fallback)
  app.get('/api/market/options', async (req, res) => {
    const symbol = String(req.query.symbol || 'NIFTY50').toUpperCase();
    const inst = instruments.find((i) => i.symbol === symbol) || instruments[0];
    const requestedExpiry = req.query.expiry ? String(req.query.expiry) : undefined;

    const liveChain = await fetchLiveGrowwOptionChain(inst, requestedExpiry);
    if (liveChain) {
      res.json(liveChain);
      return;
    }

    const validExpiries = getInstrumentExpiries(inst);
    const matched = validExpiries.find((e) => e.value === requestedExpiry) || validExpiries[0];
    const expiry = requestedExpiry || matched?.value || '01 DEC 2026';
    const days = req.query.days
      ? Math.min(180, Math.max(1, Number(req.query.days)))
      : matched?.days ?? 2;
    const baseSym = getBaseUnderlyingSymbol(inst.symbol);
    const spotInst = instruments.find((i) => i.symbol === baseSym) ?? inst;
    const futInst = instruments.find((i) => i.symbol === getFuturesSymbol(baseSym));
    const chain = generateOptionChain(spotInst, expiry, days);
    if (futInst && futInst.price > 0) {
      const decimals = spotInst.price < 10 ? 4 : 2;
      chain.futuresPrice = futInst.price;
      chain.basis = Number((futInst.price - spotInst.price).toFixed(decimals));
    }
    chain.underlying = inst.symbol;
    chain.availableExpiries = validExpiries;
    res.json(chain);
  });

  // Individual Option Contract Live Quote (CE / PE across NSE, BSE, Stock F&O, Currency & MCX)
  app.get('/api/market/option-contract/quote', async (req, res) => {
    const contractSymbol = String(req.query.contractSymbol || '').trim();
    const underlying = String(req.query.underlying || 'NIFTY50').toUpperCase();
    const strike = Number(req.query.strike || 0);
    const optionType: 'CE' | 'PE' =
      String(req.query.optionType || 'CE').toUpperCase() === 'PE' ? 'PE' : 'CE';
    const expiry = String(req.query.expiry || '');
    const days = Math.min(180, Math.max(1, Number(req.query.days || 2)));
    const fallbackLtp = Number(req.query.ltp || 0) || undefined;

    if (!Number.isFinite(strike) || strike <= 0) {
      res.status(400).json({ error: 'Valid strike price is required.' });
      return;
    }

    const resolved = await resolveOptionContractState({
      contractSymbol,
      underlying,
      strike,
      optionType,
      expiry,
      days,
      fallbackLtp,
    });

    res.json({
      instrument: resolved.instrument,
      iv: resolved.iv,
      oi: resolved.oi,
      source: resolved.source,
    });
  });

  // Individual Option Contract Candlestick History + Live State
  app.get('/api/market/option-contract/history', async (req, res) => {
    const contractSymbol = String(req.query.contractSymbol || '').trim();
    const underlying = String(req.query.underlying || 'NIFTY50').toUpperCase();
    const strike = Number(req.query.strike || 0);
    const optionType: 'CE' | 'PE' =
      String(req.query.optionType || 'CE').toUpperCase() === 'PE' ? 'PE' : 'CE';
    const expiry = String(req.query.expiry || '');
    const days = Math.min(180, Math.max(1, Number(req.query.days || 2)));
    const fallbackLtp = Number(req.query.ltp || 0) || undefined;
    const timeframe = (String(req.query.timeframe || '15m') as Timeframe) || '15m';
    const validTf: Timeframe[] = ALL_TIMEFRAMES;
    const tf = validTf.includes(timeframe) ? timeframe : '15m';
    const barsCount = Math.min(500, Math.max(40, Number(req.query.bars || 300)));

    if (!Number.isFinite(strike) || strike <= 0) {
      res.status(400).json({ error: 'Valid strike price is required.' });
      return;
    }

    const resolved = await resolveOptionContractState({
      contractSymbol,
      underlying,
      strike,
      optionType,
      expiry,
      days,
      fallbackLtp,
    });

    const candles = await fetchOptionContractCandles(
      resolved,
      strike,
      optionType,
      days,
      tf,
      barsCount
    );

    res.json({
      instrument: resolved.instrument,
      iv: resolved.iv,
      oi: resolved.oi,
      source: resolved.source,
      timeframe: tf,
      candles,
    });
  });

  // Live Bull / Bear Sentiment Meter & Put-Call Ratio (PCR) Telemetry for Any Chart Symbol
  app.get('/api/market/sentiment', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'NIFTY50').toUpperCase();
      const underlying = req.query.underlying ? String(req.query.underlying) : undefined;
      const displayName = req.query.displayName ? String(req.query.displayName) : undefined;
      const price = req.query.price ? Number(req.query.price) : undefined;
      const prevClose = req.query.prevClose ? Number(req.query.prevClose) : undefined;
      const changePct = req.query.changePct ? Number(req.query.changePct) : undefined;

      const snapshot = await buildInstrumentSentimentSnapshot({
        symbol,
        underlying,
        displayName,
        price: Number.isFinite(price) ? price : undefined,
        prevClose: Number.isFinite(prevClose) ? prevClose : undefined,
        changePct: Number.isFinite(changePct) ? changePct : undefined,
      });
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to compute sentiment snapshot',
      });
    }
  });

  const VALID_STRATEGIES: StrategyType[] = [
    'PROFIT_LOCK_TRAILING',
    'EMA_CROSSOVER',
    'RSI_MEAN_REVERSION',
    'BOLLINGER_BREAKOUT',
    'VWAP_MOMENTUM',
    'SUPERTREND_MOMENTUM',
    'MACD_ICHIMOKU_TREND',
    'ORB_PIVOT_BREAKOUT',
  ];
  const VALID_TRADE_MODES: BacktestTradeMode[] = [
    'OPTIONS_AUTO_CE_PE',
    'OPTIONS_CE_ONLY',
    'OPTIONS_PE_ONLY',
    'OPTIONS_MULTI_LEG',
    'SPOT_FUTURES',
  ];
  const VALID_STRIKES: BacktestStrikeSelection[] = ['ATM', 'ITM_1', 'ITM_2', 'OTM_1', 'OTM_2'];

  // Historical Backtesting Engine (Real Exchange History + Spot/Futures & CE/PE Options)
  app.post('/api/backtest', async (req, res) => {
    const body = req.body as Partial<BacktestRequest>;
    const symbol = String(body.symbol || 'NIFTY50').toUpperCase();
    const inst = instruments.find((i) => i.symbol === symbol);
    if (!inst) {
      res.status(400).json({ error: `Unknown symbol: ${symbol}` });
      return;
    }

    const strategyType = VALID_STRATEGIES.includes(body.strategyType as StrategyType)
      ? (body.strategyType as StrategyType)
      : 'PROFIT_LOCK_TRAILING';
    const tradeMode = VALID_TRADE_MODES.includes(body.tradeMode as BacktestTradeMode)
      ? (body.tradeMode as BacktestTradeMode)
      : 'SPOT_FUTURES';
    const strikeSelection = VALID_STRIKES.includes(body.strikeSelection as BacktestStrikeSelection)
      ? (body.strikeSelection as BacktestStrikeSelection)
      : 'ATM';
    const expiryKind: 'WEEKLY' | 'MONTHLY' =
      body.expiryKind === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY';
    const rawPayoff = body.optionPayoffStrategy as OptionPayoffStrategyId | undefined;
    const optionPayoffStrategy =
      rawPayoff && OPTION_PAYOFF_STRATEGY_MAP[rawPayoff] ? rawPayoff : null;

    const request: BacktestRequest = {
      symbol,
      timeframe: (ALL_TIMEFRAMES.includes(String(body.timeframe) as Timeframe)
        ? body.timeframe
        : '15m') as Timeframe,
      strategyType,
      barsCount: Math.min(500, Math.max(80, Number(body.barsCount || 240))),
      initialCapitalUSD: Math.max(1000, Math.min(10_000_000, Number(body.initialCapitalUSD || 100000))),
      positionSizePct: Math.max(5, Math.min(100, Number(body.positionSizePct || 40))),
      stopLossPct: Math.max(0.2, Math.min(20, Number(body.stopLossPct || 0.75))),
      takeProfitPct: Math.max(0.4, Math.min(50, Number(body.takeProfitPct || 2.5))),
      trailingStopPct: Math.max(0.1, Math.min(15, Number(body.trailingStopPct || 0.45))),
      profitLockEnabled: body.profitLockEnabled !== false,
      fastPeriod: Math.max(2, Math.min(50, Number(body.fastPeriod || 9))),
      slowPeriod: Math.max(5, Math.min(200, Number(body.slowPeriod || 21))),
      rsiPeriod: Math.max(5, Math.min(50, Number(body.rsiPeriod || 14))),
      slippageBps: Math.max(0, Math.min(50, Number(body.slippageBps ?? 1))),
      commissionBps: Math.max(0, Math.min(50, Number(body.commissionBps ?? 0))),
      tradeMode,
      strikeSelection,
      selectedStrike:
        body.selectedStrike !== null &&
        body.selectedStrike !== undefined &&
        Number(body.selectedStrike) > 0
          ? Number(body.selectedStrike)
          : null,
      expiryKind,
      lotsPerTrade: body.lotsPerTrade
        ? Math.max(1, Math.min(50, Math.round(Number(body.lotsPerTrade))))
        : undefined,
      optionPayoffStrategy,
    };

    const historicalCandles = await fetchCandlesForInstrument(
      inst,
      request.timeframe,
      request.barsCount
    );
    const result = runBacktestSimulation(inst, request, historicalCandles);
    res.json(result);
  });

  // Create or Update Algo Strategy (Spot Index benchmarks auto-route execution to Index Futures per SEBI rules)
  app.post('/api/strategies', (req, res) => {
    const body = req.body as Partial<AlgoStrategy>;
    const rawSymbol = String(body.symbol || '').toUpperCase();
    const targetSymbol = isNonTradableSpotIndex(rawSymbol)
      ? getFuturesSymbol(rawSymbol)
      : rawSymbol;
    const inst = instruments.find((i) => i.symbol === targetSymbol);
    if (!inst) {
      res.status(400).json({ error: 'Valid market symbol is required.' });
      return;
    }

    const stratType = VALID_STRATEGIES.includes(body.strategyType as StrategyType)
      ? (body.strategyType as StrategyType)
      : 'PROFIT_LOCK_TRAILING';

    const strat: AlgoStrategy = {
      id: `strat-${Date.now()}`,
      name: String(body.name || `${inst.symbol} Quant Engine`).slice(0, 80),
      symbol: inst.symbol,
      assetClass: inst.assetClass,
      strategyType: stratType,
      timeframe: (body.timeframe || '15m') as Timeframe,
      status: 'ACTIVE',
      positionSize: Math.max(1, Math.min(10000, Number(body.positionSize || inst.lotSize || 1))),
      stopLossPct: Math.max(0.2, Math.min(20, Number(body.stopLossPct || 0.8))),
      takeProfitPct: Math.max(0.4, Math.min(50, Number(body.takeProfitPct || 2.5))),
      trailingStopPct: Math.max(0.1, Math.min(15, Number(body.trailingStopPct || 0.45))),
      profitLockEnabled: body.profitLockEnabled !== false,
      fastPeriod: Math.max(2, Math.min(50, Number(body.fastPeriod || 9))),
      slowPeriod: Math.max(5, Math.min(200, Number(body.slowPeriod || 21))),
      rsiPeriod: Math.max(5, Math.min(50, Number(body.rsiPeriod || 14))),
      tradesCount: 0,
      winRate: 0,
      realizedPnlUSD: 0,
      lastSignal: 'HOLD',
      lastSignalAt: new Date().toISOString(),
      tradeMode: VALID_TRADE_MODES.includes(body.tradeMode as BacktestTradeMode)
        ? (body.tradeMode as BacktestTradeMode)
        : undefined,
      selectedStrike:
        body.selectedStrike !== null &&
        body.selectedStrike !== undefined &&
        Number(body.selectedStrike) > 0
          ? Number(body.selectedStrike)
          : null,
      optionPayoffStrategy:
        body.optionPayoffStrategy &&
        OPTION_PAYOFF_STRATEGY_MAP[body.optionPayoffStrategy as OptionPayoffStrategyId]
          ? (body.optionPayoffStrategy as OptionPayoffStrategyId)
          : null,
    };

    state.strategies.unshift(strat);
    savePersistedState(state);
    res.status(201).json(strat);
  });

  app.patch('/api/strategies/:id', (req, res) => {
    const strat = state.strategies.find((s) => s.id === req.params.id);
    if (!strat) {
      res.status(404).json({ error: 'Strategy not found' });
      return;
    }
    const { status, stopLossPct, takeProfitPct, trailingStopPct, profitLockEnabled, positionSize } =
      req.body as Partial<AlgoStrategy>;
    if (status === 'ACTIVE' || status === 'PAUSED') strat.status = status;
    if (typeof stopLossPct === 'number') strat.stopLossPct = Math.max(0.1, Math.min(25, stopLossPct));
    if (typeof takeProfitPct === 'number') strat.takeProfitPct = Math.max(0.2, Math.min(60, takeProfitPct));
    if (typeof trailingStopPct === 'number') strat.trailingStopPct = Math.max(0.1, Math.min(20, trailingStopPct));
    if (typeof profitLockEnabled === 'boolean') strat.profitLockEnabled = profitLockEnabled;
    if (typeof positionSize === 'number') strat.positionSize = Math.max(1, Math.min(10000, positionSize));
    savePersistedState(state);
    res.json(strat);
  });

  app.delete('/api/strategies/:id', (req, res) => {
    const idx = state.strategies.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Strategy not found' });
      return;
    }
    state.strategies.splice(idx, 1);
    savePersistedState(state);
    res.json({ ok: true });
  });

  // Manual / Option Order Execution (Supports Paper Desk & Live Zerodha/Angel One Routing)
  app.post('/api/orders', async (req, res) => {
    const {
      symbol,
      side,
      quantity,
      orderType,
      customPrice,
      optionTag,
      brokerConnectionId,
      executionConfirmLive,
    } = req.body as {
      symbol?: string;
      side?: 'BUY' | 'SELL';
      quantity?: number;
      orderType?: ExecutionFill['orderType'];
      customPrice?: number;
      optionTag?: string;
      brokerConnectionId?: string;
      executionConfirmLive?: boolean;
    };

    const sym = String(symbol || '').toUpperCase();
    const inst = instruments.find((i) => i.symbol === sym);
    if (!inst) {
      res.status(400).json({ error: `Invalid symbol: ${sym}` });
      return;
    }
    const cleanSide: 'BUY' | 'SELL' = side === 'SELL' ? 'SELL' : 'BUY';
    const qty = Math.max(1, Math.min(100000, Number(quantity || inst.lotSize || 1)));
    const execPrice = typeof customPrice === 'number' && customPrice > 0 ? customPrice : inst.price;

    // Enforce SEBI / Exchange Rules (spot indices cannot be traded directly; use Futures or Option Chain CE/PE)
    const compliance = evaluateSebiOrderCompliance({
      instrument: inst,
      quantity: qty,
      price: execPrice,
      isOptionOrder: Boolean(optionTag),
      optionType: orderType === 'OPTION_CE' ? 'CE' : orderType === 'OPTION_PE' ? 'PE' : undefined,
    });
    if (!compliance.allowed) {
      res.status(400).json({
        error: compliance.blockers[0],
        code: 'SEBI_RULE_VIOLATION',
        blockers: compliance.blockers,
        futuresAlternative: compliance.futuresAlternative,
      });
      return;
    }

    let brokerOrderId: string | null = null;
    let liveBrokerLabel: string | null = null;

    if (brokerConnectionId) {
      if (state.security.passphraseHash) {
        const auth = req.headers.authorization;
        const tokenPayload = auth && auth.startsWith('Bearer ') ? verifySessionToken(auth.slice(7).trim()) : null;
        if (!tokenPayload || tokenPayload.unlocked !== true) {
          res.status(401).json({ error: 'Unlock your Security Vault session before sending live broker orders.' });
          return;
        }
        if (state.security.totpEnabled && tokenPayload.totpVerified !== true) {
          res.status(401).json({ error: '2FA verification required before sending live broker orders.' });
          return;
        }
      }
      if (!executionConfirmLive) {
        res.status(400).json({ error: 'Explicit live-order confirmation is required for real broker routing.' });
        return;
      }
      const conn = state.brokerages.find((b) => b.id === brokerConnectionId);
      if (!conn) {
        res.status(404).json({ error: 'Selected broker connection not found in Vault.' });
        return;
      }
      if (conn.environment !== 'LIVE' || !conn.sessionActive) {
        res.status(400).json({
          error: `${conn.broker} must be set to LIVE environment and have an active daily session in Reports & Vault.`,
        });
        return;
      }

      let creds: StoredVaultCredentials;
      try {
        creds = JSON.parse(decryptSecret(conn.encryptedCredentials)) as StoredVaultCredentials;
      } catch {
        res.status(500).json({ error: 'Failed to decrypt broker credentials.' });
        return;
      }

      const mapped = mapInstrumentToBrokerOrder(inst, optionTag);
      const brokerOrderType: 'MARKET' | 'LIMIT' =
        orderType === 'LIMIT' && typeof customPrice === 'number' && customPrice > 0 ? 'LIMIT' : 'MARKET';

      try {
        if (resolveBrokerCode(conn.broker) === 'ZERODHA') {
          if (!creds.accessToken) throw new Error('Zerodha daily OAuth access_token missing. Reconnect in Vault.');
          const placed = await placeZerodhaOrder({
            apiKey: creds.apiKey,
            accessToken: creds.accessToken,
            exchange: mapped.exchange,
            tradingsymbol: mapped.kiteTradingSymbol,
            side: cleanSide,
            quantity: qty,
            orderType: brokerOrderType,
            price: execPrice,
          });
          brokerOrderId = placed.orderId;
          liveBrokerLabel = `Zerodha LIVE #${placed.orderId}`;
        } else if (resolveBrokerCode(conn.broker) === 'ANGEL_ONE') {
          if (!creds.jwtToken) throw new Error('Angel One daily SmartAPI session missing. Login with TOTP in Vault.');
          const found = await searchAngelOneScripToken({
            apiKey: creds.apiKey,
            jwtToken: creds.jwtToken,
            exchange: mapped.exchange,
            searchScrip: mapped.angelSearchTerm,
          });
          if (!found) {
            throw new Error(
              `Could not resolve Angel One symbol token for "${mapped.angelSearchTerm}" on ${mapped.exchange}.`
            );
          }
          const placed = await placeAngelOneOrder({
            apiKey: creds.apiKey,
            jwtToken: creds.jwtToken,
            exchange: mapped.exchange,
            tradingsymbol: found.tradingsymbol,
            symboltoken: found.symboltoken,
            side: cleanSide,
            quantity: qty,
            orderType: brokerOrderType,
            price: execPrice,
          });
          brokerOrderId = placed.orderId;
          liveBrokerLabel = `Angel One LIVE #${placed.orderId}`;
        } else {
          throw new Error(`${conn.broker} live order adapter is not configured.`);
        }
      } catch (err: unknown) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Broker order placement failed.',
        });
        return;
      }
    }

    const usdValue = toUSD(execPrice * qty, inst.nativeCurrency);
    // Flat ₹20 brokerage per executed order for both BUY and SELL across Options, Futures, Commodities & Stocks
    const feesUSD = getFlatBrokerageUSD();
    const nowIso = new Date().toISOString();

    const fill: ExecutionFill = {
      id: brokerOrderId ? `BRK-${brokerOrderId}` : nextUniqueOrderId(),
      timestamp: nowIso,
      symbol: optionTag ? `${inst.symbol} ${optionTag}` : inst.symbol,
      assetClass: optionTag ? 'FNO' : inst.assetClass,
      side: cleanSide,
      orderType: orderType || 'MARKET',
      quantity: qty,
      fillPrice: Number(execPrice.toFixed(execPrice < 10 ? 4 : 2)),
      nativeCurrency: inst.nativeCurrency,
      usdValue: Number(usdValue.toFixed(2)),
      slippageBps: 0.4,
      feesUSD,
      realizedPnlUSD: 0,
      strategyId: brokerConnectionId ? 'live-broker' : 'manual',
      strategyName: liveBrokerLabel || (optionTag ? 'Options Desk' : 'Manual Execution'),
      latencyMs: Math.floor(6 + Math.random() * 8),
      status: 'FILLED',
    };

    // Update or create position for spot/futures orders
    if (!optionTag) {
      const existing = state.positions.find((p) => p.symbol === inst.symbol);
      if (existing) {
        if ((existing.side === 'LONG' && cleanSide === 'BUY') || (existing.side === 'SHORT' && cleanSide === 'SELL')) {
          const totalQty = existing.quantity + qty;
          existing.avgEntryPrice = Number(
            ((existing.avgEntryPrice * existing.quantity + execPrice * qty) / totalQty).toFixed(
              inst.price < 10 ? 4 : 2
            )
          );
          existing.quantity = totalQty;
          existing.marginUsedUSD = Number((existing.marginUsedUSD + usdValue * 0.2).toFixed(2));
        } else {
          const closeQty = Math.min(existing.quantity, qty);
          const diff =
            existing.side === 'LONG'
              ? execPrice - existing.avgEntryPrice
              : existing.avgEntryPrice - execPrice;
          fill.realizedPnlUSD = Number((toUSD(diff * closeQty, inst.nativeCurrency) - feesUSD).toFixed(2));
          const remainingQty = qty - closeQty;
          if (remainingQty > 0) {
            const flippedUsd = toUSD(execPrice * remainingQty, inst.nativeCurrency);
            existing.side = cleanSide === 'BUY' ? 'LONG' : 'SHORT';
            existing.quantity = remainingQty;
            existing.avgEntryPrice = execPrice;
            existing.currentPrice = inst.price;
            existing.unrealizedPnlUSD = 0;
            existing.unrealizedPnlPct = 0;
            existing.marginUsedUSD = Number((flippedUsd * 0.2).toFixed(2));
            existing.strategyName = 'Manual Execution';
          } else if (existing.quantity - closeQty <= 0) {
            const posIdx = state.positions.indexOf(existing);
            if (posIdx !== -1) state.positions.splice(posIdx, 1);
          } else {
            const ratio = (existing.quantity - closeQty) / existing.quantity;
            existing.quantity -= closeQty;
            existing.marginUsedUSD = Number((existing.marginUsedUSD * ratio).toFixed(2));
          }
        }
      } else {
        state.positions.unshift({
          symbol: inst.symbol,
          assetClass: inst.assetClass,
          side: cleanSide === 'BUY' ? 'LONG' : 'SHORT',
          quantity: qty,
          avgEntryPrice: execPrice,
          currentPrice: inst.price,
          nativeCurrency: inst.nativeCurrency,
          unrealizedPnlUSD: 0,
          unrealizedPnlPct: 0,
          marginUsedUSD: Number((usdValue * 0.2).toFixed(2)),
          strategyName: 'Manual Execution',
        });
      }
    }

    state.fills.unshift(fill);
    if (state.fills.length > 250) state.fills.pop();
    savePersistedState(state);
    broadcastSSE('fill', { fill });
    res.status(201).json({ fill, positions: state.positions });
  });

  // Alerts & Notifications
  app.post('/api/alerts', (req, res) => {
    const { symbol, condition, threshold, channel } = req.body as Partial<AlertRule>;
    const sym = String(symbol || '').toUpperCase();
    if (!instruments.some((i) => i.symbol === sym)) {
      res.status(400).json({ error: 'Valid symbol required' });
      return;
    }
    const thresholdNum = Number(threshold);
    if (!Number.isFinite(thresholdNum) || thresholdNum <= 0) {
      res.status(400).json({ error: 'Positive alert threshold is required' });
      return;
    }
    const rule: AlertRule = {
      id: `alrt-${Date.now()}`,
      symbol: sym,
      condition:
        condition === 'PRICE_BELOW' || condition === 'PCT_MOVE_ABOVE' ? condition : 'PRICE_ABOVE',
      threshold: thresholdNum,
      active: true,
      triggeredAt: null,
      channel: channel === 'IN_APP_ONLY' ? 'IN_APP_ONLY' : 'IN_APP_AND_PUSH',
      createdAt: new Date().toISOString(),
    };
    state.alerts.unshift(rule);
    savePersistedState(state);
    res.status(201).json(rule);
  });

  app.delete('/api/alerts/:id', (req, res) => {
    const idx = state.alerts.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    state.alerts.splice(idx, 1);
    savePersistedState(state);
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', (_req, res) => {
    for (const n of state.notifications) n.read = true;
    savePersistedState(state);
    res.json({ ok: true });
  });

  // Cloud Sync across Mobile & Desktop
  app.get('/api/sync', (_req, res) => {
    res.json(state.sync);
  });

  app.put('/api/sync', (req, res) => {
    const body = req.body as Partial<CloudSyncState>;
    if (Array.isArray(body.watchlist)) {
      state.sync.watchlist = body.watchlist
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.toUpperCase())
        .slice(0, 40);
    }
    if (body.currency && Object.prototype.hasOwnProperty.call(CURRENCIES, body.currency)) {
      state.sync.currency = body.currency as CurrencyCode;
    }
    if (body.theme === 'dark' || body.theme === 'light') {
      state.sync.theme = body.theme;
    }
    if (
      body.layoutPreset &&
      ['EXECUTION_DESK', 'TECHNICAL_MATRIX', 'FNO_OPTIONS', 'MOBILE_COMPANION'].includes(
        body.layoutPreset
      )
    ) {
      state.sync.layoutPreset = body.layoutPreset;
    }
    if (body.visibleWidgets && typeof body.visibleWidgets === 'object') {
      state.sync.visibleWidgets = {
        kpiStrip: Boolean(body.visibleWidgets.kpiStrip),
        strategyEngine: Boolean(body.visibleWidgets.strategyEngine),
        orderTicket: Boolean(body.visibleWidgets.orderTicket),
        positionsPanel: Boolean(body.visibleWidgets.positionsPanel),
        executionTape: Boolean(body.visibleWidgets.executionTape),
      };
    }
    state.sync.lastSyncedAt = new Date().toISOString();
    savePersistedState(state);
    res.json(state.sync);
  });

  // Real-Time Gemini News Sentiment Analysis
  app.post('/api/news/sentiment', async (req, res) => {
    const { title, summary, query } = req.body as {
      title?: string;
      summary?: string;
      query?: string;
    };

    const textToAnalyze = [title, summary, query]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' — ')
      .slice(0, 2000);

    if (!textToAnalyze) {
      res.status(400).json({ error: 'Provide a headline, summary, or market thesis to analyze.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Add your key to enable live AI sentiment analysis.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze the following Indian financial news/catalyst for algorithmic trading across Indian Indices (NIFTY50, BANKNIFTY, FINNIFTY, MIDCPNIFTY, SENSEX, BANKEX), NSE Equities (RELIANCE, TCS, HDFCBANK, INFY, ICICIBANK, SBIN, BHARTIARTL, AXISBANK, KOTAKBANK, LT, ITC, TATAMOTORS), MCX Commodities (MCXGOLD, MCXSILVER, MCXCRUDEOIL, MCXNATGAS, MCXCOPPER), NSE-CDS Currency (USDINR, EURINR, GBPINR, JPYINR), and Indian F&O Derivatives:\n\n"${textToAnalyze}"`,
        config: {
          systemInstruction:
            'You are an institutional Indian quantitative macro & derivatives analyst. Return strictly structured JSON evaluating Indian market sentiment, confidence (0-100), impact horizon, affected Indian ticker symbols from the universe, key RBI/macro/technical drivers, and a concise algorithmic strategy recommendation.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sentiment: {
                type: Type.STRING,
                description: 'Must be one of BULLISH, BEARISH, or NEUTRAL',
              },
              confidence: {
                type: Type.INTEGER,
                description: 'Confidence score from 0 to 100',
              },
              impactHorizon: {
                type: Type.STRING,
                description: 'e.g., Intraday (1-4H), Short-Term (1-5D), or Medium-Term (1-4W)',
              },
              affectedSymbols: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Indian ticker symbols most affected, e.g., NIFTY50, BANKNIFTY, RELIANCE, MCXGOLD',
              },
              keyDrivers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 4 concise drivers',
              },
              algoSignalRecommendation: {
                type: Type.STRING,
                description: 'Actionable systematic bias or risk management guidance',
              },
              summary: {
                type: Type.STRING,
                description: 'Concise 2-sentence institutional assessment',
              },
            },
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw);
      const cleanSentiment = ['BULLISH', 'BEARISH', 'NEUTRAL'].includes(parsed.sentiment)
        ? parsed.sentiment
        : 'NEUTRAL';

      res.json({
        sentiment: cleanSentiment,
        confidence: Math.max(0, Math.min(100, Number(parsed.confidence || 72))),
        impactHorizon: String(parsed.impactHorizon || 'Short-Term (1-3D)'),
        affectedSymbols: Array.isArray(parsed.affectedSymbols) ? parsed.affectedSymbols.slice(0, 6) : [],
        keyDrivers: Array.isArray(parsed.keyDrivers) ? parsed.keyDrivers.slice(0, 4) : [],
        algoSignalRecommendation: String(
          parsed.algoSignalRecommendation || 'Maintain trailing profit-lock stops aligned with volatility.'
        ),
        summary: String(parsed.summary || 'Analysis completed.'),
        analyzedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upstream sentiment analysis error';
      console.error('Gemini sentiment error:', err);
      res.status(502).json({
        error: `Sentiment analysis failed: ${msg}`,
      });
    }
  });

  // AI Quantitative + FII/DII Deep Research Trade Engine (Indices PE/CE, Stock PE/CE, Commodity PE/CE, Currency, Futures, BTST, Hedging)
  const buildAiTradeDeps = () => ({
    getInstruments: () => instruments,
    getAlgoTrades: () => state.algoTrades,
    getHolidays: () => syncedHolidays,
    getIndiaVix: () => fetchLiveIndiaVix(),
    fetchCandles: (inst: MarketInstrument, tf: Timeframe, barsCount: number) =>
      fetchCandlesForInstrument(inst, tf, barsCount),
    getOptionChain: async (inst: MarketInstrument): Promise<OptionChainSnapshot> => {
      const liveChain = await fetchLiveGrowwOptionChain(inst);
      if (liveChain) return liveChain;
      const validExpiries = getInstrumentExpiries(inst);
      const firstExp = validExpiries[0];
      const baseSym = getBaseUnderlyingSymbol(inst.symbol);
      const spotInst = instruments.find((i) => i.symbol === baseSym) ?? inst;
      const futInst = instruments.find((i) => i.symbol === getFuturesSymbol(baseSym));
      const chain = generateOptionChain(
        spotInst,
        firstExp?.value || '29 DEC 2026',
        firstExp?.days ?? 5
      );
      if (futInst && futInst.price > 0) {
        const decimals = spotInst.price < 10 ? 4 : 2;
        chain.futuresPrice = futInst.price;
        chain.basis = Number((futInst.price - spotInst.price).toFixed(decimals));
      }
      chain.underlying = inst.symbol;
      chain.availableExpiries = validExpiries;
      return chain;
    },
  });

  app.get('/api/ai-trades', async (req, res) => {
    try {
      const minMovePct = req.query.minMovePct ? Number(req.query.minMovePct) : 0.7;
      const preferredRatio = req.query.ratio === '1:3' ? '1:3' : '1:2';
      const refresh = req.query.refresh === '1';
      const snapshot = await generateAiTradeScan(buildAiTradeDeps(), {
        minMovePct: Number.isFinite(minMovePct) ? minMovePct : 0.7,
        preferredRatio,
        forceRefresh: refresh,
      });
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate AI trade research scan',
      });
    }
  });

  app.post('/api/ai-trades/scan', async (req, res) => {
    try {
      const body = (req.body || {}) as { minMovePct?: number; ratio?: '1:2' | '1:3' };
      const minMovePct = typeof body.minMovePct === 'number' ? body.minMovePct : 0.7;
      const preferredRatio = body.ratio === '1:3' ? '1:3' : '1:2';
      const snapshot = await generateAiTradeScan(buildAiTradeDeps(), {
        minMovePct,
        preferredRatio,
        forceRefresh: true,
      });
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to run AI deep research scan',
      });
    }
  });

  // Security & 2FA Status / Setup / Login / Enroll / Verify
  app.get('/api/security/status', (req, res) => {
    const auth = req.headers.authorization;
    let unlocked = !state.security.passphraseHash;
    let totpVerified = !state.security.totpEnabled;

    if (auth && auth.startsWith('Bearer ')) {
      const payload = verifySessionToken(auth.slice(7).trim());
      if (payload && payload.unlocked === true) {
        unlocked = true;
        totpVerified = !state.security.totpEnabled || payload.totpVerified === true;
      }
    }

    res.json({
      passphraseConfigured: Boolean(state.security.passphraseHash),
      totpEnabled: state.security.totpEnabled,
      unlocked: unlocked && totpVerified,
      requiresTotpStep: unlocked && state.security.totpEnabled && !totpVerified,
    });
  });

  app.post('/api/security/setup', (req, res) => {
    const { passphrase } = req.body as { passphrase?: string };
    if (state.security.passphraseHash) {
      res.status(409).json({ error: 'Vault passphrase is already configured. Unlock with your existing passphrase.' });
      return;
    }
    if (!passphrase || typeof passphrase !== 'string' || passphrase.length < 8) {
      res.status(400).json({ error: 'Passphrase must be at least 8 characters.' });
      return;
    }
    const { hash, salt } = hashPassword(passphrase);
    state.security.passphraseHash = hash;
    state.security.passphraseSalt = salt;
    savePersistedState(state);

    const token = signSessionToken({
      unlocked: true,
      totpVerified: !state.security.totpEnabled,
      exp: Date.now() + 8 * 3600_000,
    });
    res.status(201).json({ token, unlocked: true });
  });

  app.post('/api/security/unlock', (req, res) => {
    const { passphrase, totpCode } = req.body as { passphrase?: string; totpCode?: string };
    if (!state.security.passphraseHash || !state.security.passphraseSalt) {
      res.status(400).json({ error: 'No vault passphrase configured yet.' });
      return;
    }
    if (!passphrase || !verifyPassword(passphrase, state.security.passphraseHash, state.security.passphraseSalt)) {
      res.status(401).json({ error: 'Incorrect vault passphrase.' });
      return;
    }

    let totpVerified = !state.security.totpEnabled;
    if (state.security.totpEnabled && state.security.totpSecretEncrypted) {
      const secret = decryptSecret(state.security.totpSecretEncrypted);
      if (!totpCode || !verifyTOTP(secret, totpCode)) {
        res.status(401).json({ error: 'Valid 6-digit 2FA authenticator code is required.' });
        return;
      }
      totpVerified = true;
    }

    const token = signSessionToken({
      unlocked: true,
      totpVerified,
      exp: Date.now() + 8 * 3600_000,
    });
    res.json({ token, unlocked: true });
  });

  app.post('/api/security/2fa/enroll', requireVaultSessionIfClaimed, (_req, res) => {
    const rawSecret = crypto.randomBytes(20);
    const base32Secret = toBase32(rawSecret);
    state.security.totpSecretEncrypted = encryptSecret(base32Secret);
    savePersistedState(state);
    const currentCode = generateTOTP(base32Secret, 0);
    res.json({
      base32Secret,
      otpauthUri: `otpauth://totp/Infinity:Trader?secret=${base32Secret}&issuer=Infinity`,
      currentVerificationPreview: currentCode,
    });
  });

  app.post('/api/security/2fa/activate', requireVaultSessionIfClaimed, (req, res) => {
    const { code } = req.body as { code?: string };
    if (!state.security.totpSecretEncrypted) {
      res.status(400).json({ error: 'Generate a 2FA secret first.' });
      return;
    }
    const secret = decryptSecret(state.security.totpSecretEncrypted);
    if (!code || !verifyTOTP(secret, code)) {
      res.status(400).json({ error: 'Invalid 6-digit verification code. Check your authenticator clock.' });
      return;
    }
    state.security.totpEnabled = true;
    savePersistedState(state);
    const token = signSessionToken({
      unlocked: true,
      totpVerified: true,
      exp: Date.now() + 8 * 3600_000,
    });
    res.json({ ok: true, totpEnabled: true, token });
  });

  app.post('/api/security/2fa/disable', requireVaultSessionIfClaimed, (req, res) => {
    const { code } = req.body as { code?: string };
    if (state.security.totpEnabled && state.security.totpSecretEncrypted) {
      const secret = decryptSecret(state.security.totpSecretEncrypted);
      if (!code || !verifyTOTP(secret, code)) {
        res.status(401).json({ error: 'Enter current 6-digit 2FA code to disable.' });
        return;
      }
    }
    state.security.totpEnabled = false;
    state.security.totpSecretEncrypted = null;
    savePersistedState(state);
    res.json({ ok: true, totpEnabled: false });
  });

  // Encrypted Brokerage API Key Vault
  app.get('/api/vault/connections', requireVaultSessionIfClaimed, (_req, res) => {
    const sanitized: BrokerageConnection[] = state.brokerages.map(
      ({ encryptedCredentials: _ignored, ...pub }) => ({
        ...pub,
        brokerCode: pub.brokerCode ?? resolveBrokerCode(pub.broker),
      })
    );
    res.json({ connections: sanitized });
  });

  app.post('/api/vault/connections', requireVaultSessionIfClaimed, (req, res) => {
    const { broker, environment, label, apiKey, apiSecret, permissions, useEnvCredentials } = req.body as {
      broker?: string;
      environment?: 'LIVE' | 'PAPER';
      label?: string;
      apiKey?: string;
      apiSecret?: string;
      permissions?: string[];
      useEnvCredentials?: boolean;
    };

    const bName = String(broker || '').slice(0, 60);
    const bCode = resolveBrokerCode(bName);

    let resolvedKey = String(apiKey || '').trim();
    let resolvedSecret = String(apiSecret || '').trim();

    if (useEnvCredentials) {
      if (bCode === 'ZERODHA') {
        resolvedKey = String(process.env.ZERODHA_API_KEY || '').trim();
        resolvedSecret = String(process.env.ZERODHA_API_SECRET || '').trim();
      } else if (bCode === 'ANGEL_ONE') {
        resolvedKey = String(process.env.ANGELONE_API_KEY || '').trim();
        resolvedSecret = String(process.env.ANGELONE_API_SECRET || 'SMARTAPI_SESSION').trim();
      }
    }

    if (!bName || resolvedKey.length < 4) {
      res.status(400).json({ error: 'Broker name and valid API Key (min 4 chars) are required.' });
      return;
    }
    if (bCode !== 'ANGEL_ONE' && resolvedSecret.length < 6) {
      res.status(400).json({ error: 'API Secret (min 6 chars) is required for this broker.' });
      return;
    }

    const maskedKey = `••••${resolvedKey.slice(-4).toUpperCase()}`;
    const credPayload: StoredVaultCredentials = {
      apiKey: resolvedKey,
      apiSecret: resolvedSecret || undefined,
    };
    const encryptedCredentials = encryptSecret(JSON.stringify(credPayload));

    const record: StoredBrokerageRecord = {
      id: `brk-${Date.now()}`,
      broker: bName,
      brokerCode: bCode,
      environment: environment === 'LIVE' ? 'LIVE' : 'PAPER',
      label: String(label || `${bName} Desk`).slice(0, 60),
      maskedKey,
      permissions: Array.isArray(permissions) ? permissions.slice(0, 6) : ['READ_MARKET', 'EXECUTE_ORDERS'],
      encryptionAlgorithm: 'AES-256-GCM',
      connected: true,
      lastVerifiedAt: new Date().toISOString(),
      sessionActive: false,
      clientCode: null,
      clientName: null,
      sessionExpiresAt: null,
      lastSessionAt: null,
      lastError: null,
      encryptedCredentials,
    };

    state.brokerages.unshift(record);
    savePersistedState(state);
    const { encryptedCredentials: _ignored, ...pub } = record;
    res.status(201).json(pub);
  });

  app.post('/api/vault/connections/:id/verify', requireVaultSessionIfClaimed, (req, res) => {
    const rec = state.brokerages.find((b) => b.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    try {
      const decrypted = JSON.parse(decryptSecret(rec.encryptedCredentials)) as StoredVaultCredentials;
      const valid = Boolean(decrypted.apiKey);
      rec.connected = valid;
      rec.lastVerifiedAt = new Date().toISOString();
      savePersistedState(state);
      const { encryptedCredentials: _ignored, ...pub } = rec;
      res.json({ verified: valid, connection: pub });
    } catch {
      res.status(500).json({ error: 'Vault decryption integrity check failed.' });
    }
  });

  app.delete('/api/vault/connections/:id', requireVaultSessionIfClaimed, (req, res) => {
    const idx = state.brokerages.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    state.brokerages.splice(idx, 1);
    savePersistedState(state);
    res.json({ ok: true });
  });

  // Live Indian Demat Broker Integrations (Zerodha Kite Connect OAuth + Angel One SmartAPI)
  app.get('/api/broker/config', (req, res) => {
    const baseUrl = getAppBaseUrl(req);
    res.json({
      appBaseUrl: baseUrl,
      callbackUrlZerodha: `${baseUrl}/api/broker/zerodha/callback`,
      hasEnvZerodha: Boolean(process.env.ZERODHA_API_KEY && process.env.ZERODHA_API_SECRET),
      hasEnvAngelOne: Boolean(process.env.ANGELONE_API_KEY),
    });
  });

  app.get('/api/broker/zerodha/url', requireVaultSessionIfClaimed, (req, res) => {
    const connectionId = String(req.query.connectionId || '').trim();
    const rec = state.brokerages.find((b) => b.id === connectionId);
    if (!rec || resolveBrokerCode(rec.broker) !== 'ZERODHA') {
      res.status(404).json({ error: 'Zerodha Kite connection not found in Vault.' });
      return;
    }

    let creds: StoredVaultCredentials;
    try {
      creds = JSON.parse(decryptSecret(rec.encryptedCredentials)) as StoredVaultCredentials;
    } catch {
      res.status(500).json({ error: 'Failed to decrypt Zerodha credentials.' });
      return;
    }
    if (!creds.apiKey || !creds.apiSecret) {
      res.status(400).json({ error: 'Zerodha API Key and API Secret must be saved in Vault first.' });
      return;
    }

    const now = Date.now();
    for (const [k, v] of zerodhaOAuthStates.entries()) {
      if (v.expiresAt < now) zerodhaOAuthStates.delete(k);
    }

    const stateNonce = crypto.randomBytes(16).toString('hex');
    zerodhaOAuthStates.set(stateNonce, {
      connectionId: rec.id,
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      expiresAt: now + 10 * 60_000,
    });

    const url = buildZerodhaLoginUrl(creds.apiKey, stateNonce);
    const callbackUrl = `${getAppBaseUrl(req)}/api/broker/zerodha/callback`;
    res.json({ url, callbackUrl });
  });

  const handleZerodhaCallback = async (req: Request, res: Response) => {
    const requestToken = String(req.query.request_token || '').trim();
    const status = String(req.query.status || '').trim().toLowerCase();
    const stateNonce = String(req.query.state || '').trim();

    const renderPopupPage = (ok: boolean, message: string, payload: Record<string, unknown> = {}) => {
      const safePayload = JSON.stringify({ type: ok ? 'BROKER_OAUTH_SUCCESS' : 'BROKER_OAUTH_ERROR', broker: 'ZERODHA', message, ...payload });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
<head><title>Zerodha Kite Authentication</title></head>
<body style="font-family:system-ui,sans-serif;background:#0b111e;color:#e2e8f0;padding:24px;text-align:center;">
  <h3 id="title"></h3>
  <p id="msg" style="color:#94a3b8;font-size:14px;"></p>
  <script>
    const data = ${safePayload};
    document.getElementById('title').textContent = data.type === 'BROKER_OAUTH_SUCCESS' ? 'Zerodha Kite Connected' : 'Zerodha Connection Error';
    document.getElementById('msg').textContent = data.message || '';
    if (window.opener) {
      window.opener.postMessage(data, '*');
      setTimeout(function () { window.close(); }, 600);
    }
  </script>
</body>
</html>`);
    };

    if (status && status !== 'success') {
      renderPopupPage(false, `Zerodha login cancelled or returned status=${status}.`);
      return;
    }

    if (!requestToken) {
      renderPopupPage(false, 'Missing request_token from Zerodha redirect.');
      return;
    }

    let pending = stateNonce ? zerodhaOAuthStates.get(stateNonce) : undefined;
    if (stateNonce && pending) {
      zerodhaOAuthStates.delete(stateNonce);
    } else if (!pending) {
      // Fallback: find single stored Zerodha connection if state was stripped by custom redirect
      const zerodhaConns = state.brokerages.filter((b) => resolveBrokerCode(b.broker) === 'ZERODHA');
      if (zerodhaConns.length === 1) {
        try {
          const creds = JSON.parse(decryptSecret(zerodhaConns[0].encryptedCredentials)) as StoredVaultCredentials;
          if (creds.apiKey && creds.apiSecret) {
            pending = {
              connectionId: zerodhaConns[0].id,
              apiKey: creds.apiKey,
              apiSecret: creds.apiSecret,
              expiresAt: Date.now() + 60_000,
            };
          }
        } catch {
          pending = undefined;
        }
      }
    }

    if (!pending) {
      renderPopupPage(false, 'OAuth session expired or invalid state. Please retry Connect Zerodha from Vault.');
      return;
    }

    const rec = state.brokerages.find((b) => b.id === pending!.connectionId);
    if (!rec) {
      renderPopupPage(false, 'Zerodha connection record no longer exists.');
      return;
    }

    try {
      const session = await exchangeZerodhaRequestToken({
        apiKey: pending.apiKey,
        apiSecret: pending.apiSecret,
        requestToken,
      });

      const updatedCreds: StoredVaultCredentials = {
        apiKey: pending.apiKey,
        apiSecret: pending.apiSecret,
        accessToken: session.accessToken,
        publicToken: session.publicToken,
        clientCode: session.userId,
        clientName: session.userName,
      };
      rec.encryptedCredentials = encryptSecret(JSON.stringify(updatedCreds));
      rec.sessionActive = true;
      rec.clientCode = session.userId || null;
      rec.clientName = session.userName || null;
      rec.lastSessionAt = new Date().toISOString();
      rec.sessionExpiresAt = getNextIstMorningResetIso();
      rec.lastError = null;
      savePersistedState(state);

      renderPopupPage(
        true,
        `Connected Kite ID ${session.userId}. You can close this window.`,
        { connectionId: rec.id, clientCode: session.userId, clientName: session.userName }
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Zerodha session exchange failed.';
      rec.sessionActive = false;
      rec.lastError = msg;
      savePersistedState(state);
      renderPopupPage(false, msg);
    }
  };

  app.get(['/api/broker/zerodha/callback', '/api/broker/zerodha/callback/'], handleZerodhaCallback);

  app.post('/api/broker/angelone/login', requireVaultSessionIfClaimed, async (req, res) => {
    const { connectionId, clientCode, mpin, totp } = req.body as {
      connectionId?: string;
      clientCode?: string;
      mpin?: string;
      totp?: string;
    };

    const rec = state.brokerages.find((b) => b.id === connectionId);
    if (!rec || resolveBrokerCode(rec.broker) !== 'ANGEL_ONE') {
      res.status(404).json({ error: 'Angel One SmartAPI connection not found in Vault.' });
      return;
    }
    if (!clientCode || !mpin || !totp || !/^\d{6}$/.test(totp.trim())) {
      res.status(400).json({ error: 'Client Code, MPIN, and 6-digit TOTP code are required.' });
      return;
    }

    let creds: StoredVaultCredentials;
    try {
      creds = JSON.parse(decryptSecret(rec.encryptedCredentials)) as StoredVaultCredentials;
    } catch {
      res.status(500).json({ error: 'Failed to decrypt Angel One API key.' });
      return;
    }

    try {
      // MPIN & TOTP are used strictly once in-memory for SmartAPI session creation and NEVER stored
      const session = await angelOneSessionLogin({
        apiKey: creds.apiKey,
        clientCode,
        mpin,
        totp,
      });

      const updatedCreds: StoredVaultCredentials = {
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
        jwtToken: session.jwtToken,
        refreshToken: session.refreshToken,
        feedToken: session.feedToken,
        clientCode: session.clientCode,
        clientName: session.clientName ?? undefined,
      };
      rec.encryptedCredentials = encryptSecret(JSON.stringify(updatedCreds));
      rec.sessionActive = true;
      rec.clientCode = session.clientCode;
      rec.clientName = session.clientName;
      rec.lastSessionAt = new Date().toISOString();
      rec.sessionExpiresAt = getNextIstMorningResetIso();
      rec.lastError = null;
      savePersistedState(state);

      const { encryptedCredentials: _ignored, ...pub } = rec;
      res.json({ ok: true, connection: pub });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Angel One SmartAPI authentication failed.';
      rec.sessionActive = false;
      rec.lastError = msg;
      savePersistedState(state);
      res.status(401).json({ error: msg });
    }
  });

  app.get('/api/broker/connections/:id/portfolio', requireVaultSessionIfClaimed, async (req, res) => {
    const rec = state.brokerages.find((b) => b.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }

    let creds: StoredVaultCredentials;
    try {
      creds = JSON.parse(decryptSecret(rec.encryptedCredentials)) as StoredVaultCredentials;
    } catch {
      res.status(500).json({ error: 'Failed to decrypt broker credentials.' });
      return;
    }

    const code = resolveBrokerCode(rec.broker);
    try {
      if (code === 'ZERODHA') {
        if (!creds.accessToken) {
          res.status(400).json({ error: 'Zerodha session not active. Click Connect Zerodha first.' });
          return;
        }
        const portfolio = await fetchZerodhaPortfolio({
          connectionId: rec.id,
          apiKey: creds.apiKey,
          accessToken: creds.accessToken,
          clientCode: rec.clientCode || creds.clientCode || 'KITE',
          clientName: rec.clientName ?? creds.clientName ?? null,
        });
        res.json(portfolio);
        return;
      }

      if (code === 'ANGEL_ONE') {
        if (!creds.jwtToken) {
          res.status(400).json({ error: 'Angel One session not active. Sign in with TOTP first.' });
          return;
        }
        const portfolio = await fetchAngelOnePortfolio({
          connectionId: rec.id,
          apiKey: creds.apiKey,
          jwtToken: creds.jwtToken,
          clientCode: rec.clientCode || creds.clientCode || 'SMARTAPI',
          clientName: rec.clientName ?? creds.clientName ?? null,
        });
        res.json(portfolio);
        return;
      }

      res.status(400).json({ error: `Live portfolio sync is supported for Zerodha Kite and Angel One SmartAPI.` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Broker portfolio sync failed.';
      rec.lastError = msg;
      savePersistedState(state);
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/broker/connections/:id/disconnect', requireVaultSessionIfClaimed, async (req, res) => {
    const rec = state.brokerages.find((b) => b.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    try {
      const creds = JSON.parse(decryptSecret(rec.encryptedCredentials)) as StoredVaultCredentials;
      const code = resolveBrokerCode(rec.broker);
      if (code === 'ZERODHA' && creds.accessToken) {
        await logoutZerodhaSession(creds.apiKey, creds.accessToken);
      } else if (code === 'ANGEL_ONE' && creds.jwtToken && creds.clientCode) {
        await logoutAngelOneSession({
          apiKey: creds.apiKey,
          jwtToken: creds.jwtToken,
          clientCode: creds.clientCode,
        });
      }
      const cleaned: StoredVaultCredentials = {
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
      };
      rec.encryptedCredentials = encryptSecret(JSON.stringify(cleaned));
      rec.sessionActive = false;
      rec.sessionExpiresAt = null;
      rec.lastError = null;
      savePersistedState(state);
      const { encryptedCredentials: _ignored, ...pub } = rec;
      res.json({ ok: true, connection: pub });
    } catch {
      res.status(500).json({ error: 'Failed to revoke broker session.' });
    }
  });

  // Tax & Performance Reports (JSON + CSV download)
  app.get('/api/reports/tax', (req, res) => {
    const requestedCurrency = String(req.query.currency || state.sync.currency || 'INR');
    const currency: CurrencyCode = Object.prototype.hasOwnProperty.call(CURRENCIES, requestedCurrency)
      ? (requestedCurrency as CurrencyCode)
      : 'INR';
    const format = String(req.query.format || 'json').toLowerCase();

    const tradeCountByClass: Record<AssetClass, number> = {
      INDICES: 0,
      STOCKS: 0,
      COMMODITIES: 0,
      CURRENCY: 0,
      FNO: 0,
    };

    let shortTermCapitalGainsUSD = 0;
    let longTermCapitalGainsUSD = 0;
    let fnoDerivativesPnlUSD = 0;
    let fnoTurnoverUSD = 0;
    let commoditiesMetalsPnlUSD = 0;
    let totalBrokerageAndFeesUSD = 0;

    for (const fill of state.fills) {
      tradeCountByClass[fill.assetClass] = (tradeCountByClass[fill.assetClass] || 0) + 1;
      totalBrokerageAndFeesUSD += fill.feesUSD;
      if (fill.assetClass === 'FNO' || fill.orderType === 'OPTION_CE' || fill.orderType === 'OPTION_PE') {
        fnoDerivativesPnlUSD += fill.realizedPnlUSD;
        fnoTurnoverUSD += fill.usdValue + Math.abs(fill.realizedPnlUSD);
      } else if (fill.assetClass === 'COMMODITIES') {
        commoditiesMetalsPnlUSD += fill.realizedPnlUSD;
      } else {
        shortTermCapitalGainsUSD += fill.realizedPnlUSD * 0.78;
        longTermCapitalGainsUSD += fill.realizedPnlUSD * 0.22;
      }
    }

    const totalGrossPnlUSD =
      shortTermCapitalGainsUSD + longTermCapitalGainsUSD + fnoDerivativesPnlUSD + commoditiesMetalsPnlUSD;
    const estimatedTaxableNetUSD = totalGrossPnlUSD - totalBrokerageAndFeesUSD;

    const summary: TaxSummaryReport = {
      fiscalYear: 'FY 2026-27',
      generatedAt: new Date().toISOString(),
      currency,
      shortTermCapitalGainsUSD: Number(shortTermCapitalGainsUSD.toFixed(2)),
      longTermCapitalGainsUSD: Number(longTermCapitalGainsUSD.toFixed(2)),
      fnoDerivativesPnlUSD: Number(fnoDerivativesPnlUSD.toFixed(2)),
      fnoTurnoverUSD: Number(fnoTurnoverUSD.toFixed(2)),
      commoditiesMetalsPnlUSD: Number(commoditiesMetalsPnlUSD.toFixed(2)),
      totalGrossPnlUSD: Number(totalGrossPnlUSD.toFixed(2)),
      totalBrokerageAndFeesUSD: Number(totalBrokerageAndFeesUSD.toFixed(2)),
      estimatedTaxableNetUSD: Number(estimatedTaxableNetUSD.toFixed(2)),
      tradeCountByClass,
    };

    if (format === 'csv') {
      const headers = [
        'Order ID',
        'Timestamp',
        'Symbol',
        'Asset Class',
        'Side',
        'Order Type',
        'Quantity',
        'Fill Price',
        'Native Currency',
        'USD Value',
        'Fees USD',
        'Realized PnL USD',
        'Strategy',
        'Latency ms',
      ];
      const rows = state.fills.map((f) =>
        [
          f.id,
          f.timestamp,
          f.symbol,
          f.assetClass,
          f.side,
          f.orderType,
          f.quantity,
          f.fillPrice,
          f.nativeCurrency,
          f.usdValue,
          f.feesUSD,
          f.realizedPnlUSD,
          f.strategyName,
          f.latencyMs,
        ]
          .map(sanitizeCSVCell)
          .join(',')
      );
      const csv = [headers.join(','), ...rows].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="infinity-tax-ledger-2026.csv"');
      res.send(csv);
      return;
    }

    res.json({ summary, fills: state.fills });
  });

  const httpServer = http.createServer(app);

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) return next();
          const patched = result.code
            .replace('console.debug("[vite] connecting...");', 'void 0;')
            .replace('transport.connect(createHMRHandler(handleMessage));', 'void 0;');
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Infinity server listening on http://0.0.0.0:${PORT}`);

    let closedStep = 0;
    const scheduleNextLiveLoop = (delayMs: number) => {
      setTimeout(runOneSecondLoop, delayMs);
    };

    const runOneSecondLoop = async () => {
      const startedAt = Date.now();
      const now = new Date();
      const anyIndianOpen = EXCHANGE_SCHEDULES.some((s) =>
        isExchangeOpen(s.exchange, now, syncedHolidays)
      );
      if (anyIndianOpen || closedStep % 60 === 0) {
        closedStep = 0;
        await syncLiveMarketData({ skipBroadcast: true }).catch(() => {});
      }
      closedStep += 1;
      runMarketTickLifecycle(lastMarketSyncAt);
      const elapsed = Date.now() - startedAt;
      scheduleNextLiveLoop(Math.max(100, 1000 - elapsed));
    };

    syncHolidayCalendar()
      .then((snap) =>
        console.log(
          `Synced ${snap.holidays.length} Indian exchange/public holidays (${snap.openCount} Indian exchanges open, ${snap.closedCount} closed, ${snap.holidayCountToday} on holiday today).`
        )
      )
      .catch((err) => console.error('Initial holiday calendar sync warning:', err))
      .then(() => refreshFuturesMetadata(true))
      .then(() => syncLiveMarketData())
      .then((r) => console.log(`Synced ${r.updatedCount} live/closing market quotes.`))
      .catch((err) => console.error('Initial market sync warning:', err))
      .finally(() => {
        scheduleNextLiveLoop(1000);
      });

    setInterval(() => {
      syncHolidayCalendar().catch(() => {});
    }, 6 * 60 * 60_000);

    startSebiAutoSyncScheduler((sebiSnap) => {
      broadcastSSE('sebiRulesUpdated', sebiSnap);
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
