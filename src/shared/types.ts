export type AssetClass = 'INDICES' | 'STOCKS' | 'COMMODITIES' | 'CURRENCY' | 'FNO';

export type DerivativeSegment = 'EQUITY_INDEX' | 'EQUITY_STOCK' | 'CURRENCY' | 'COMMODITY';

export type CurrencyCode = 'INR';

export type Timeframe =
  | '1m'
  | '3m'
  | '5m'
  | '10m'
  | '15m'
  | '30m'
  | '1H'
  | '2H'
  | '3H'
  | '1D'
  | '1W'
  | '1M';

export const ALL_TIMEFRAMES: Timeframe[] = [
  '1m',
  '3m',
  '5m',
  '10m',
  '15m',
  '30m',
  '1H',
  '2H',
  '3H',
  '1D',
  '1W',
  '1M',
];

export type StrategyType =
  | 'EMA_CROSSOVER'
  | 'RSI_MEAN_REVERSION'
  | 'BOLLINGER_BREAKOUT'
  | 'VWAP_MOMENTUM'
  | 'PROFIT_LOCK_TRAILING'
  | 'SUPERTREND_MOMENTUM'
  | 'MACD_ICHIMOKU_TREND'
  | 'ORB_PIVOT_BREAKOUT';

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  label: string;
  rateFromUSD: number;
  decimals: number;
}

export interface MarketInstrument {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  derivativeSegment?: DerivativeSegment;
  contractType?: 'SPOT' | 'FUTURES';
  exchange: string;
  nativeCurrency: CurrencyCode;
  basePrice: number;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  lotSize: number;
  volatility: number;
  hasOptions: boolean;
  sector?: string;
  marketStatus?: 'OPEN' | 'CLOSED';
  lastMarketTimestamp?: number;
}

export interface CandleBar {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OptionContractSide {
  contractSymbol: string;
  ltp: number;
  bid: number;
  ask: number;
  iv: number;
  oi: number;
  oiChange: number;
  volume: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
}

export interface OptionChainRow {
  strike: number;
  isATM: boolean;
  call: OptionContractSide;
  put: OptionContractSide;
}

export interface ExpirySeries {
  label: string;
  value: string;
  days: number;
  kind: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';
  exchangeDayRule: string;
}

export interface OptionChainSnapshot {
  underlying: string;
  spotPrice: number;
  futuresPrice: number;
  basis: number;
  expiry: string;
  daysToExpiry: number;
  strikeStep?: number;
  exchangeDayRule?: string;
  availableExpiries?: ExpirySeries[];
  pcr: number;
  maxPain: number;
  atmIV: number;
  rows: OptionChainRow[];
}

export interface SelectedOptionContract {
  contractSymbol: string;
  underlying: string;
  strike: number;
  optionType: 'CE' | 'PE';
  expiry: string;
  daysToExpiry: number;
  ltp: number;
  exchange: string;
  lotSize: number;
  iv: number;
  oi: number;
  volume: number;
}

export interface AlgoStrategy {
  id: string;
  name: string;
  symbol: string;
  assetClass: AssetClass;
  strategyType: StrategyType;
  timeframe: Timeframe;
  status: 'ACTIVE' | 'PAUSED';
  positionSize: number;
  stopLossPct: number;
  takeProfitPct: number;
  trailingStopPct: number;
  profitLockEnabled: boolean;
  fastPeriod: number;
  slowPeriod: number;
  rsiPeriod: number;
  tradesCount: number;
  winRate: number;
  realizedPnlUSD: number;
  lastSignal: 'BUY' | 'SELL' | 'HOLD';
  lastSignalAt: string;
  tradeMode?: BacktestTradeMode;
  selectedStrike?: number | null;
  optionPayoffStrategy?: OptionPayoffStrategyId | null;
}

export interface ExecutionFill {
  id: string;
  timestamp: string;
  symbol: string;
  assetClass: AssetClass;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'ALGO_AUTO' | 'OPTION_CE' | 'OPTION_PE';
  quantity: number;
  fillPrice: number;
  nativeCurrency: CurrencyCode;
  usdValue: number;
  slippageBps: number;
  feesUSD: number;
  realizedPnlUSD: number;
  strategyId: string;
  strategyName: string;
  latencyMs: number;
  status: 'FILLED' | 'HEDGED';
  tradeId?: string;
  entryTime?: string;
  entryPrice?: number;
  exitTime?: string | null;
  exitPrice?: number | null;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  stopLossHit?: boolean;
  exitReason?: AlgoTradeRecord['exitReason'];
}

export interface AlgoTradeRecord {
  id: string;
  strategyId: string;
  strategyName: string;
  symbol: string;
  assetClass: AssetClass;
  side: 'LONG' | 'SHORT';
  status: 'OPEN' | 'CLOSED';
  quantity: number;
  nativeCurrency: CurrencyCode;
  entryTime: string;
  entryPrice: number;
  currentPrice: number;
  exitTime: string | null;
  exitPrice: number | null;
  stopLossPrice: number;
  takeProfitPrice: number;
  trailingStopPrice: number;
  stopLossHit: boolean;
  exitReason:
    | 'ONGOING'
    | 'STOP_LOSS_HIT'
    | 'TAKE_PROFIT'
    | 'TRAILING_LOCK'
    | 'SIGNAL_EXIT'
    | 'MANUAL_CLOSE';
  realizedPnlUSD: number;
  unrealizedPnlUSD: number;
  unrealizedPnlPct: number;
  demandZone?: { low: number; high: number };
  supplyZone?: { low: number; high: number };
}

export interface PositionRecord {
  symbol: string;
  assetClass: AssetClass;
  side: 'LONG' | 'SHORT';
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  nativeCurrency: CurrencyCode;
  unrealizedPnlUSD: number;
  unrealizedPnlPct: number;
  marginUsedUSD: number;
  strategyName: string;
}

export interface AlertRule {
  id: string;
  symbol: string;
  condition: 'PRICE_ABOVE' | 'PRICE_BELOW' | 'PCT_MOVE_ABOVE';
  threshold: number;
  active: boolean;
  triggeredAt: string | null;
  channel: 'IN_APP_AND_PUSH' | 'IN_APP_ONLY';
  createdAt: string;
}

export interface TriggeredNotification {
  id: string;
  title: string;
  message: string;
  symbol: string;
  severity: 'NOMINAL' | 'WARNING' | 'CRITICAL';
  timestamp: string;
  read: boolean;
}

export type BacktestTradeMode =
  | 'OPTIONS_AUTO_CE_PE'
  | 'OPTIONS_CE_ONLY'
  | 'OPTIONS_PE_ONLY'
  | 'OPTIONS_MULTI_LEG'
  | 'SPOT_FUTURES';

export type BacktestStrikeSelection = 'ATM' | 'ITM_1' | 'ITM_2' | 'OTM_1' | 'OTM_2';

export type OptionPayoffCategory = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'OTHERS';

export type OptionPayoffStrategyId =
  | 'BUY_CALL'
  | 'SELL_PUT'
  | 'BULL_CALL_SPREAD'
  | 'BULL_PUT_SPREAD'
  | 'CALL_RATIO_BACK_SPREAD'
  | 'LONG_CALENDAR_CALLS'
  | 'BULL_CONDOR'
  | 'BULL_BUTTERFLY'
  | 'RANGE_FORWARD'
  | 'LONG_SYNTHETIC_FUTURE'
  | 'BUY_PUT'
  | 'SELL_CALL'
  | 'BEAR_CALL_SPREAD'
  | 'BEAR_PUT_SPREAD'
  | 'PUT_RATIO_BACK_SPREAD'
  | 'LONG_CALENDAR_PUTS'
  | 'BEAR_CONDOR'
  | 'BEAR_BUTTERFLY'
  | 'RISK_REVERSAL'
  | 'SHORT_SYNTHETIC_FUTURE'
  | 'SHORT_STRADDLE'
  | 'IRON_BUTTERFLY'
  | 'SHORT_STRANGLE'
  | 'SHORT_IRON_CONDOR'
  | 'BATMAN'
  | 'DOUBLE_PLATEAU'
  | 'JADE_LIZARD'
  | 'REVERSE_JADE_LIZARD'
  | 'CALL_RATIO_SPREAD'
  | 'PUT_RATIO_SPREAD'
  | 'LONG_STRADDLE'
  | 'LONG_IRON_BUTTERFLY'
  | 'LONG_STRANGLE'
  | 'LONG_IRON_CONDOR'
  | 'STRIP'
  | 'STRAP';

export interface BacktestRequest {
  symbol: string;
  timeframe: Timeframe;
  strategyType: StrategyType;
  barsCount: number;
  initialCapitalUSD: number;
  positionSizePct: number;
  stopLossPct: number;
  takeProfitPct: number;
  trailingStopPct: number;
  profitLockEnabled: boolean;
  fastPeriod: number;
  slowPeriod: number;
  rsiPeriod: number;
  slippageBps: number;
  commissionBps: number;
  tradeMode?: BacktestTradeMode;
  strikeSelection?: BacktestStrikeSelection;
  selectedStrike?: number | null;
  expiryKind?: 'WEEKLY' | 'MONTHLY';
  lotsPerTrade?: number;
  optionPayoffStrategy?: OptionPayoffStrategyId | null;
}

export interface BacktestTrade {
  id: number;
  entryTime: number;
  exitTime: number;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  grossPnlUSD: number;
  feesUSD: number;
  netPnlUSD: number;
  returnPct: number;
  exitReason: 'TAKE_PROFIT' | 'TRAILING_LOCK' | 'STOP_LOSS' | 'SIGNAL_EXIT';
  contractSymbol?: string;
  optionType?: 'CE' | 'PE';
  strike?: number;
  lots?: number;
  underlyingEntryPrice?: number;
  underlyingExitPrice?: number;
  ivPct?: number;
}

export interface BacktestPoint {
  time: number;
  equityUSD: number;
  drawdownPct: number;
  benchmarkUSD: number;
}

export interface BacktestResult {
  request: BacktestRequest;
  metrics: {
    finalEquityUSD: number;
    netProfitUSD: number;
    netReturnPct: number;
    cagrPct: number;
    sharpeRatio: number;
    sortinoRatio: number;
    profitFactor: number;
    winRatePct: number;
    maxDrawdownPct: number;
    totalTrades: number;
    winningTrades: number;
    losingTrades: number;
    avgTradePnlUSD: number;
    expectancyUSD: number;
  };
  tradeModeSummary?: {
    tradeMode: BacktestTradeMode;
    isOptions: boolean;
    ceTrades: number;
    peTrades: number;
    strikeSelection: BacktestStrikeSelection;
    selectedStrike?: number | null;
    expiryKind: 'WEEKLY' | 'MONTHLY';
    lotSize: number;
    optionPayoffStrategy?: OptionPayoffStrategyId | null;
    dataSource: 'LIVE_EXCHANGE_HISTORY' | 'MODEL_SIMULATED';
  };
  equityCurve: BacktestPoint[];
  trades: BacktestTrade[];
  candles: CandleBar[];
}

export interface NewsArticle {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  category: 'INDICES' | 'STOCKS' | 'GOLD_SILVER' | 'FNO' | 'MACRO';
  relatedSymbols: string[];
  summary: string;
  baselineSentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface SentimentAnalysisResult {
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number;
  impactHorizon: string;
  affectedSymbols: string[];
  keyDrivers: string[];
  algoSignalRecommendation: string;
  summary: string;
  analyzedAt: string;
}

export type BrokerCode = 'ZERODHA' | 'ANGEL_ONE' | 'OTHER';

export interface BrokerageConnection {
  id: string;
  broker: string;
  brokerCode?: BrokerCode;
  environment: 'LIVE' | 'PAPER';
  label: string;
  maskedKey: string;
  permissions: string[];
  encryptionAlgorithm: string;
  connected: boolean;
  lastVerifiedAt: string;
  sessionActive?: boolean;
  clientCode?: string | null;
  clientName?: string | null;
  sessionExpiresAt?: string | null;
  lastSessionAt?: string | null;
  lastError?: string | null;
}

export interface BrokerHoldingRow {
  tradingsymbol: string;
  exchange: string;
  quantity: number;
  averagePrice: number;
  lastPrice: number;
  pnl: number;
}

export interface BrokerPositionRow {
  tradingsymbol: string;
  exchange: string;
  product: string;
  quantity: number;
  averagePrice: number;
  lastPrice: number;
  pnl: number;
}

export interface BrokerOrderRow {
  orderId: string;
  tradingsymbol: string;
  exchange: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  status: string;
  orderTimestamp: string;
}

export interface BrokerPortfolioSnapshot {
  connectionId: string;
  brokerCode: BrokerCode;
  brokerLabel: string;
  clientCode: string;
  clientName: string | null;
  fetchedAt: string;
  availableCashINR: number;
  utilizedMarginINR: number;
  collateralINR: number;
  holdings: BrokerHoldingRow[];
  positions: BrokerPositionRow[];
  orders: BrokerOrderRow[];
}

export interface TaxSummaryReport {
  fiscalYear: string;
  generatedAt: string;
  currency: CurrencyCode;
  shortTermCapitalGainsUSD: number;
  longTermCapitalGainsUSD: number;
  fnoDerivativesPnlUSD: number;
  fnoTurnoverUSD: number;
  commoditiesMetalsPnlUSD: number;
  totalGrossPnlUSD: number;
  totalBrokerageAndFeesUSD: number;
  estimatedTaxableNetUSD: number;
  tradeCountByClass: Record<AssetClass, number>;
}

export interface CloudSyncState {
  watchlist: string[];
  currency: CurrencyCode;
  theme: 'dark' | 'light';
  layoutPreset: 'EXECUTION_DESK' | 'TECHNICAL_MATRIX' | 'FNO_OPTIONS' | 'MOBILE_COMPANION';
  visibleWidgets: {
    kpiStrip: boolean;
    strategyEngine: boolean;
    orderTicket: boolean;
    positionsPanel: boolean;
    executionTape: boolean;
  };
  lastSyncedAt: string;
}

export interface ExchangeHolidayEntry {
  id: string;
  date: string; // YYYY-MM-DD in exchange local timezone
  name: string;
  country: string;
  countryCode: string;
  exchanges: string[];
  category: 'PUBLIC_HOLIDAY' | 'MARKET_HOLIDAY' | 'EARLY_CLOSE' | 'PARTIAL_SESSION';
  marketAction: 'CLOSED_ALL_DAY' | 'EARLY_CLOSE' | 'EVENING_ONLY' | 'OPEN_REGULAR';
  openTimeAMPM?: string;
  closeTimeAMPM?: string;
  note?: string;
  source: 'EXCHANGE_CALENDAR' | 'PUBLIC_HOLIDAY_API';
}

export interface ExchangeScheduleConfig {
  exchange: string;
  name: string;
  country: string;
  countryCode: string;
  region: 'India';
  timeZone: string;
  tzAbbr: string;
  dailyHoursAMPM: string;
  openMinutes: number;
  closeMinutes: number;
  lunchBreak?: {
    startMinutes: number;
    endMinutes: number;
    labelAMPM: string;
  };
  is24hGlobex?: boolean;
  benchmarkSymbol: string;
}

export interface ExchangeSessionStatus {
  exchange: string;
  name: string;
  country: string;
  countryCode: string;
  region: ExchangeScheduleConfig['region'];
  timeZone: string;
  tzAbbr: string;
  localDate: string;
  localTimeAMPM: string;
  localDay: string;
  dailyHoursAMPM: string;
  todayHoursAMPM: string;
  isOpen: boolean;
  status: 'OPEN' | 'CLOSED' | 'HOLIDAY' | 'LUNCH_BREAK' | 'WEEKEND' | 'EARLY_CLOSE';
  statusLabel: string;
  statusReason: string;
  nextTransitionText: string;
  activeHoliday: ExchangeHolidayEntry | null;
  benchmarkSymbol: string;
  subSessionLabel?: string;
  allowedOrderTypes?: Array<'MARKET' | 'LIMIT'>;
  settlementMethodLabel?: string;
  fnoCutoffLabel?: string;
}

export interface GlobalMarketsCalendarSnapshot {
  generatedAt: string;
  lastHolidaySyncAt: string;
  syncedSources: string[];
  openCount: number;
  closedCount: number;
  holidayCountToday: number;
  exchanges: ExchangeSessionStatus[];
  holidays: ExchangeHolidayEntry[];
}

export type IpoPhase = 'ONGOING' | 'UPCOMING' | 'LISTED';

export type IpoBoardType = 'MAINBOARD' | 'SME';

export interface IpoCategoryBid {
  category: string;
  categoryLabel: string;
  categorySubText: string;
  lotSize: number;
  minBidQuantity: number;
  minPrice: number;
  maxPrice: number;
  categoryDiscount: number;
  cutOffTime: string | null;
  isCategoryActive: boolean;
  minInvestmentINR: number;
}

export interface IpoSubscriptionTier {
  category: string;
  categoryName: string;
  subscriptionRate: number | null;
}

export interface IpoFinancialSeries {
  title: string;
  yearly: Record<string, number>;
  quarterly: Record<string, number>;
}

export interface IpoLeadManagerDetail {
  name: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
}

export interface IpoRegistrarDetails {
  name: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  allotmentUrl: string | null;
}

export interface IpoCompanyContact {
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
}

export interface IpoLotSizeTier {
  category: string;
  lots: number | null;
  shares: number | null;
  amountINR: number | null;
}

export interface IpoReservationRow {
  category: string;
  shares: number | null;
  pctOfNetIssue: string | null;
  pctOfTotalIssue: string | null;
  maxAllottees: number | null;
}

export interface IpoApplicationStats {
  retailPortionPct: string | null;
  retailSharesOffered: number | null;
  retailMaxAllottees: number | null;
  retailApproxApplications: number | null;
  shniPortionPct: string | null;
  shniSharesOffered: number | null;
  shniMaxAllottees: number | null;
  shniApproxApplications: number | null;
  bhniPortionPct: string | null;
  bhniSharesOffered: number | null;
  bhniMaxAllottees: number | null;
  bhniApproxApplications: number | null;
  totalApplicationsReported: number | null;
  anchorShares: number | null;
  qibShares: number | null;
  marketMakerShares: number | null;
}

export interface IpoValuationMetrics {
  periodLabel: string | null;
  roePct: number | null;
  rocePct: number | null;
  debtEquity: number | null;
  ronwPct: number | null;
  patMarginPct: number | null;
  ebitdaMarginPct: number | null;
  priceToBook: number | null;
  navINR: number | null;
  epsPre: number | null;
  epsPost: number | null;
  pePre: number | null;
  pePost: number | null;
  marketCapPreCr: number | null;
  marketCapPostCr: number | null;
}

export interface IpoFinancialStatementRow {
  metric: string;
  values: Record<string, number | null>;
}

export interface IpoPeerComparisonItem {
  companyName: string;
  symbol: string | null;
  revenueCr: number | null;
  marketCapCr: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  ronwPct: number | null;
  roePct: number | null;
  navINR: number | null;
  isTargetCompany?: boolean;
}

export interface IpoShareholdingBreakdown {
  preIssuePromoterPct: number | null;
  postIssuePromoterPct: number | null;
  preIssuePublicPct: number | null;
  postIssuePublicPct: number | null;
  preIssueShares: number | null;
  postIssueShares: number | null;
}

export interface IpoSummaryItem {
  id: string;
  growwSlug: string | null;
  chittorgarhUrl: string | null;
  symbol: string;
  companyName: string;
  companyShortName: string;
  phase: IpoPhase;
  listingStatus: 'OPEN' | 'UPCOMING' | 'LISTED' | 'CLOSED_AWAITING_LISTING';
  boardType: IpoBoardType;
  isin: string | null;
  logoUrl: string | null;
  sector: string | null;
  pricingMethod: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  issuePrice: number | null;
  listingPrice: number | null;
  listingReturnPct: number | null;
  lotSize: number | null;
  minBidQty: number | null;
  minInvestmentINR: number | null;
  issueSizeCr: number | null;
  freshCapitalCr: number | null;
  freshCapitalPct: number | null;
  ofsCr: number | null;
  ofsPct: number | null;
  overallSubscription: number | null;
  openingDate: string | null;
  closingDate: string | null;
  allotmentDate: string | null;
  listingDate: string | null;
  exchanges: string[];
  listingGroups?: string[];
  leadManager: string | null;
  leadManagers?: string[];
  registrar: string | null;
  rtaLink: string | null;
  documentUrl: string | null;
  bseScripCode: string | null;
  nseScripCode: string | null;
  isPreApply: boolean;
  isListed: boolean;
  bannerText: string | null;
  sourceUrls: string[];
  gmpINR: number | null;
  gmpPct: number | null;
  estListingPriceINR: number | null;
  estLotGainINR: number | null;
  gmpLowINR: number | null;
  gmpHighINR: number | null;
  gmpTrend: 'UP' | 'DOWN' | 'FLAT' | null;
  gmpRating: number | null;
  gmpUpdatedAt: string | null;
  gmpSource: string | null;
  listingYear?: number | null;
  listingDayCloseINR?: number | null;
  investorgainUrl?: string | null;
  ipocentralUrl?: string | null;
}

export interface IpoDetailData extends IpoSummaryItem {
  faceValue: number | null;
  tickSize: number | null;
  cutOffPrice: number | null;
  issueType: string | null;
  dailyStartTime: string | null;
  dailyEndTime: string | null;
  lastBidPlaceTime: string | null;
  t1ModStartDate: string | null;
  t1ModEndDate: string | null;
  t1ModStartTime: string | null;
  t1ModEndTime: string | null;
  isAllotmentAnnounced: boolean;
  subscriptionUpdatedAt: string | null;
  applicationDetails: string | null;
  aboutCompany: {
    yearFounded?: string;
    managingDirector?: string;
    aboutCompany?: string;
  } | null;
  categories: IpoCategoryBid[];
  subscriptionRates: IpoSubscriptionTier[];
  financials: IpoFinancialSeries[];
  pros: string[];
  cons: string[];
  faqs: Array<{ question: string; answer: string }>;
  peerList: Array<Record<string, unknown>> | null;
  listingGroupDetail?: {
    nseGroup: string | null;
    bseGroup: string | null;
    exchangesLabel: string;
  };
  leadManagersList?: IpoLeadManagerDetail[];
  registrarDetails?: IpoRegistrarDetails;
  companyContact?: IpoCompanyContact;
  lotSizeDetails?: IpoLotSizeTier[];
  reservationBreakdown?: IpoReservationRow[];
  applicationStats?: IpoApplicationStats;
  valuations?: IpoValuationMetrics;
  financialPeriods?: string[];
  financialStatements?: IpoFinancialStatementRow[];
  peersComparison?: IpoPeerComparisonItem[];
  shareholding?: IpoShareholdingBreakdown;
  promoters?: string[];
  issueObjects?: Array<{ object: string; amountCr: number | null }>;
  fetchedAt: string;
}

export interface IpoWebFeedSnapshot {
  fetchedAt: string;
  sources: string[];
  counts: {
    ongoing: number;
    upcoming: number;
    listed: number;
    mainboard: number;
    sme: number;
    total: number;
  };
  ongoing: IpoSummaryItem[];
  upcoming: IpoSummaryItem[];
  listed: IpoSummaryItem[];
}

export interface FiiDiiDailyRecord {
  date: string; // YYYY-MM-DD
  displayDate: string;
  fiiGrossBuyCr: number | null;
  fiiGrossSellCr: number | null;
  fiiNetCr: number;
  diiGrossBuyCr: number | null;
  diiGrossSellCr: number | null;
  diiNetCr: number;
  combinedNetCr: number;
  fiiIndexFuturesCr: number | null;
  fiiIndexOptionsCr: number | null;
  fiiStockFuturesCr: number | null;
  fiiStockOptionsCr: number | null;
  niftyClose: number | null;
  niftyChangePct: number | null;
  sensexClose: number | null;
  sensexChangePct: number | null;
  sources: string[];
}

export interface FiiDiiSnapshot {
  fetchedAt: string;
  sources: string[];
  latestDate: string | null;
  summary: {
    fiiNetTotalCr: number;
    diiNetTotalCr: number;
    combinedNetTotalCr: number;
    fiiGrossBuyTotalCr: number;
    fiiGrossSellTotalCr: number;
    diiGrossBuyTotalCr: number;
    diiGrossSellTotalCr: number;
    fiiIndexFuturesTotalCr: number;
    fiiIndexOptionsTotalCr: number;
    fiiStockFuturesTotalCr: number;
    fiiStockOptionsTotalCr: number;
    fiiPositiveDays: number;
    diiPositiveDays: number;
    totalDays: number;
    flowRegime: 'DUAL_ACCUMULATION' | 'DII_ABSORBING_FII_SELLING' | 'FII_LED_RALLY' | 'BROAD_OUTFLOW';
  };
  records: FiiDiiDailyRecord[];
}

export type ParticipantCategory = 'FII' | 'DII' | 'Pro' | 'Client' | 'TOTAL';

export interface ParticipantDerivativesRow {
  clientType: ParticipantCategory;
  futureIndexLong: number;
  futureIndexShort: number;
  futureIndexNet: number;
  futureStockLong: number;
  futureStockShort: number;
  futureStockNet: number;
  optionIndexCallLong: number;
  optionIndexCallShort: number;
  optionIndexPutLong: number;
  optionIndexPutShort: number;
  optionStockCallLong: number;
  optionStockCallShort: number;
  optionStockPutLong: number;
  optionStockPutShort: number;
  totalLongContracts: number;
  totalShortContracts: number;
  totalNetContracts: number;
}

export interface ParticipantSessionSnapshot {
  date: string;
  displayDate: string;
  openInterest: ParticipantDerivativesRow[];
  tradingVolume: ParticipantDerivativesRow[];
  turnoverCr: {
    fiiCashNetCr: number | null;
    diiCashNetCr: number | null;
    fiiIndexFuturesCr: number | null;
    fiiIndexOptionsCr: number | null;
    fiiStockFuturesCr: number | null;
    fiiStockOptionsCr: number | null;
  } | null;
  fiiOptionDeltas?: {
    callLongChg: number;
    callShortChg: number;
    putLongChg: number;
    putShortChg: number;
    indexFutOiValueCr: number;
    stockFutOiValueCr: number;
  } | null;
  sourceNote?: string;
}

export interface StockInstitutionalDeal {
  id: string;
  dealType: 'BULK' | 'BLOCK';
  exchange: 'NSE' | 'BSE';
  date: string;
  symbol: string;
  companyName: string;
  clientName: string;
  participantClass: 'FII' | 'DII' | 'PRO_HNI';
  side: 'BUY' | 'SELL';
  quantity: number;
  priceINR: number;
  valueCr: number;
  remarks: string | null;
}

export interface StockDealZoneSummary {
  symbol: string;
  companyName: string;
  buyValueCr: number;
  sellValueCr: number;
  netValueCr: number;
  buyQty: number;
  sellQty: number;
  demandAvgPriceINR: number | null;
  supplyAvgPriceINR: number | null;
  fiiCount: number;
  diiCount: number;
  totalDeals: number;
}

export type DerivativesBuildup =
  | 'LONG_BUILDUP'
  | 'SHORT_BUILDUP'
  | 'SHORT_COVERING'
  | 'LONG_UNWINDING'
  | 'NEUTRAL';

export interface DerivativeFuturesSummary {
  symbol: string;
  expiry: string;
  contractName: string;
  underlyingPrice: number;
  closePrice: number;
  settlementPrice: number;
  highPrice: number;
  lowPrice: number;
  openInterest: number;
  oiChange: number;
  volumeContracts: number;
  tradingValueCr: number;
  lotSize: number;
  buildup: DerivativesBuildup;
}

export interface StrikeFlowRow {
  strike: number;
  callLtp: number;
  callVolume: number;
  callValueCr: number;
  callOI: number;
  callOIChange: number;
  putLtp: number;
  putVolume: number;
  putValueCr: number;
  putOI: number;
  putOIChange: number;
  totalCallPutValueCr: number;
  zoneBias: 'STRONG_DEMAND' | 'DEMAND' | 'STRONG_SUPPLY' | 'SUPPLY' | 'PIVOT' | 'NEUTRAL';
}

export interface SupplyDemandZone {
  kind: 'DEMAND' | 'SUPPLY';
  rank: 'PRIMARY' | 'SECONDARY';
  strikePrice: number;
  zoneLow: number;
  zoneHigh: number;
  driverSide: 'PE_WRITING_PUT_WALL' | 'CE_WRITING_CALL_WALL' | 'FUTURES_VWAP' | 'CASH_BLOCK_DEAL';
  openInterest: number;
  oiChange: number;
  volumeContracts: number;
  tradingValueCr: number;
  label: string;
}

export interface UnderlyingSupplyDemandDetail {
  symbol: string;
  bhavSymbol: string;
  segment: 'INDEX' | 'STOCK';
  source: string;
  tradeDate: string;
  spotPrice: number;
  lotSize: number;
  activeExpiry: string;
  availableExpiries: string[];
  futures: DerivativeFuturesSummary[];
  pcrByOI: number;
  pcrByVolume: number;
  maxPainStrike: number;
  totalCallValueCr: number;
  totalPutValueCr: number;
  totalFuturesValueCr: number;
  supplyZones: SupplyDemandZone[];
  demandZones: SupplyDemandZone[];
  strikes: StrikeFlowRow[];
  stockCashDeals: StockInstitutionalDeal[];
  note?: string;
}

export interface CommodityMarketFlowItem {
  symbol: string;
  name: string;
  expiry: string;
  contractName: string;
  priceINR: number;
  avgPriceINR: number;
  prevCloseINR: number;
  highPriceINR: number;
  lowPriceINR: number;
  changePct: number;
  totalBuyQty: number;
  totalSellQty: number;
  buySellRatio: number;
  volume: number;
  tradingValueCr: number;
  openInterest: number;
  oiChange: number;
  oiChangePct: number;
  buildup: DerivativesBuildup;
  strikeStep: number;
  demandZone: { low: number; high: number; anchorStrike: number };
  supplyZone: { low: number; high: number; anchorStrike: number };
  strikeLevels: Array<{
    strike: number;
    distancePct: number;
    zoneRole: 'PRIMARY_SUPPLY' | 'SECONDARY_SUPPLY' | 'ATM_PIVOT' | 'SECONDARY_DEMAND' | 'PRIMARY_DEMAND' | 'NEUTRAL';
  }>;
  availableExpiries?: string[];
  source: string;
}

export interface InstitutionalDeepSnapshot {
  fetchedAt: string;
  tradeDate: string | null;
  sources: string[];
  participantSessions: ParticipantSessionSnapshot[];
  bulkBlockDeals: StockInstitutionalDeal[];
  stockDealZones: StockDealZoneSummary[];
  bhavCopyTradeDate: string | null;
  availableIndices: Array<{
    symbol: string;
    bhavSymbol: string;
    spotPrice: number;
    totalTradedValueCr: number;
    futuresOIChange: number;
    pcrOI: number;
    topSupplyStrike: number | null;
    topDemandStrike: number | null;
  }>;
  availableStocks: Array<{
    symbol: string;
    spotPrice: number;
    futuresClose: number;
    futuresOIChange: number;
    futuresBuildup: DerivativesBuildup;
    totalTradedValueCr: number;
    pcrOI: number;
    topSupplyStrike: number | null;
    topDemandStrike: number | null;
  }>;
  commodities: CommodityMarketFlowItem[];
}

export type SentimentRegime =
  | 'EXTREME_BEARISH'
  | 'MODERATELY_BEARISH'
  | 'NEUTRAL'
  | 'MODERATELY_BULLISH'
  | 'EXTREME_BULLISH';

export interface SentimentPlaybookItem {
  strategyId: OptionPayoffStrategyId;
  title: string;
  badge: string;
  rationale: string;
}

export interface MarketSentimentSnapshot {
  symbol: string;
  baseSymbol: string;
  displayName: string;
  assetClass: AssetClass;
  fetchedAt: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  sentimentScore: number; // 0..100
  bullPct: number; // 0..100
  bearPct: number; // 100 - bullPct
  regime: SentimentRegime;
  regimeLabel: string;
  pcrOI: number;
  totalPutOI: number;
  totalCallOI: number;
  pcrVolume: number;
  totalPutVol: number;
  totalCallVol: number;
  chgOiPcr: number;
  totalPutOiChg: number;
  totalCallOiChg: number;
  breadthLabel: string;
  advances: number;
  declines: number;
  bullBreadthPct: number;
  indiaVix: number;
  avgCallIV: number;
  avgPutIV: number;
  ivSkew: number;
  interpretation: string;
  playbook: SentimentPlaybookItem[];
  dataSource: 'LIVE_EXCHANGE_CHAIN' | 'LIVE_MCX_SYNTHETIC' | 'LIVE_SYNTHETIC_MODEL';
}

export interface LiquiditySectorNode {
  id: string;
  name: string;
  turnoverCr: number;
  advances: number;
  declines: number;
  changePct: number;
  flowDirection: 'INFLOW' | 'OUTFLOW';
  flowSharePct: number;
  stockCount: number;
  topSymbol: string | null;
}

export interface LiquidityTradePick {
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  segmentTag: 'INDICES' | 'STOCKS' | 'FNO' | 'COMMODITIES' | 'CURRENCY' | 'ALGO';
  rank: number;
  totalUniverse: number;
  direction: 'BULLISH' | 'BEARISH';
  score: number;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  vwapQty: number;
  vwapDeltaText: string;
  turnoverCr: number;
  buyRatioPct: number;
  buildupLabel: 'LONG BUILDUP' | 'SHORT BUILDUP' | 'SHORT COVERING' | 'LONG UNWINDING';
  obPrice: number;
  zoneLow: number;
  zoneHigh: number;
  s1: number;
  r1: number;
  r2: number;
  riskReward: string;
  sparkline: number[];
  hasLiveAlgoTrade?: boolean;
  algoTradeSide?: 'LONG' | 'SHORT';
  algoTradeStatus?: 'OPEN' | 'CLOSED';
}

export interface LiquidityPoolNode {
  count: number;
  buildupLabel: string;
  topSymbols: Array<{
    symbol: string;
    sector: string;
    score: number;
    price: number;
    changePct: number;
  }>;
}

export interface LiquidityStreamSnapshot {
  fetchedAt: string;
  marketStatus: 'OPEN' | 'CLOSED';
  buyingInflowPct: number;
  sellingOutflowPct: number;
  totalUniverseTrades: number;
  bullishCount: number;
  bearishCount: number;
  sectors: LiquiditySectorNode[];
  bullishPool: LiquidityPoolNode;
  bearishPool: LiquidityPoolNode;
  picks: LiquidityTradePick[];
  blockDeals: StockInstitutionalDeal[];
  blockDealsTotalCr: number;
  sources: string[];
}

export type AiTradeSegment =
  | 'ALL'
  | 'INDICES_OPTIONS'
  | 'STOCK_OPTIONS'
  | 'COMMODITY_OPTIONS'
  | 'CURRENCY'
  | 'FUTURES'
  | 'BTST'
  | 'HEDGING';

export type AiTradeStyle = 'CALL' | 'PUT' | 'SELL' | 'BTST' | 'HEDGING' | 'FUT';

export type AiTradeRiskRatio = '1:2' | '1:3';

export type AiTradeHorizon = 'WEEKLY' | 'SHORT_TERM' | 'LONG_TERM';

export type FiiDiiAlignmentTag =
  | 'FII_ALIGNED'
  | 'DII_SUPPORTED'
  | 'DUAL_INSTITUTIONAL'
  | 'CONTRARIAN_HEDGE'
  | 'PRO_FLOW';

export interface AiTradeFiiDiiDossier {
  fetchedAt: string;
  latestDate: string | null;
  flowRegime: FiiDiiSnapshot['summary']['flowRegime'];
  fiiNetCashCr: number;
  diiNetCashCr: number;
  combinedNetCashCr: number;
  fiiIndexFuturesCr: number;
  fiiIndexOptionsCr: number;
  fiiStockFuturesCr: number;
  fiiStockOptionsCr: number;
  fiiIndexLongContracts: number;
  fiiIndexShortContracts: number;
  fiiIndexNetContracts: number;
  fiiLongShortRatioPct: number;
  fiiStockNetContracts: number;
  fiiCallLongMinusShort: number;
  fiiPutLongMinusShort: number;
  diiNetDerivativesContracts: number;
  proNetDerivativesContracts: number;
  clientNetDerivativesContracts: number;
  technicalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'HEDGED';
  niftyAnchorPrice: number;
  niftyRsi14: number;
  niftyEmaTrend: string;
  niftyPcrOI: number;
  indiaVix: number;
  upcomingExpiries: Array<{
    symbol: string;
    expiry: string;
    daysToExpiry: number;
    kind: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';
  }>;
  upcomingHolidays: Array<{
    date: string;
    name: string;
    exchanges: string[];
  }>;
  topDemandZones: Array<{ symbol: string; strike: number; valueCr: number }>;
  topSupplyZones: Array<{ symbol: string; strike: number; valueCr: number }>;
  technicalSignals: string[];
  aiDeepResearchSummary: string | null;
  aiMacroCatalystNote: string | null;
  aiStrategyGuidance: string | null;
}

export type CatalystReasonCategory =
  | 'FII_DII'
  | 'CANDLESTICK_MTF'
  | 'POLITICAL_BUDGET'
  | 'WORLD_WAR_GEO'
  | 'RESULTS_EARNINGS'
  | 'DIVIDEND_BUYBACK_BONUS_SPLIT'
  | 'CONTRACT_EVENT'
  | 'OPTION_OI_PCR';

export interface AiCatalystFeedItem {
  id: string;
  category: CatalystReasonCategory;
  categoryLabel: string;
  headline: string;
  source: string;
  publishedAt: string;
  impactBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'VOLATILE';
  relatedSymbols: string[];
  summary: string;
}

export interface CandlestickTimeframeSignal {
  timeframe: Timeframe;
  pattern: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  strength: number; // 1..3
}

export interface AiTradeReasonFactor {
  category: CatalystReasonCategory;
  label: string;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'VOLATILE';
  detail: string;
}

export interface AiTradeDiagnostic {
  mtfAlignmentText: string;
  ivRegime: 'LOW_IV_BUY' | 'BALANCED_IV' | 'HIGH_IV_SELL';
  netExpectancyAfterCostsPct: number;
  warnings: string[];
  readinessLabel: 'OPTIMAL' | 'CAUTION_EVENT_EXPIRY' | 'HIGH_VOLATILITY';
}

export interface AiTradeSetup {
  id: string;
  symbol: string;
  underlying: string;
  displayContract: string;
  contractSymbol: string | null;
  segment: Exclude<AiTradeSegment, 'ALL'>;
  segmentLabel: string;
  exchange: string;
  tradeStyle: AiTradeStyle;
  horizon: AiTradeHorizon;
  horizonLabel: string;
  holdingWindow: string;
  strategyPayoffId: OptionPayoffStrategyId;
  strategyCategory: OptionPayoffCategory;
  strategyName: string;
  action: 'BUY' | 'SELL';
  optionType: 'CE' | 'PE' | null;
  strike: number | null;
  expiry: string;
  daysToExpiry: number;
  lotSize: number;
  spotPrice: number;
  entryPrice: number;
  stopLossPrice: number;
  target1Price: number; // 1:2 R:R
  target2Price: number; // 1:3 R:R
  preferredRatio: AiTradeRiskRatio;
  riskPct: number;
  reward1Pct: number; // >= 0.7%
  reward2Pct: number;
  minSlPoints: number;
  target1Points: number;
  target2Points: number;
  minRiskINR: number;
  maxProfit1to2INR: number;
  maxProfit1to3INR: number;
  confidenceScore: number; // 0..100
  rsi14: number;
  ema9: number;
  ema21: number;
  ema50: number;
  emaBias: 'BULLISH_STACK' | 'BEARISH_STACK' | 'CROSSOVER_UP' | 'CROSSOVER_DOWN' | 'CONSOLIDATION';
  atr14: number;
  atrPct: number;
  pcr: number;
  iv: number;
  maxPain: number | null;
  supportZone: number;
  resistanceZone: number;
  buildupLabel: string;
  liquidityBias: string;
  fiiDiiAlignment: FiiDiiAlignmentTag;
  fiiDiiNote: string;
  hedgeLegSummary: string | null;
  technicalRationale: string;
  whySelectedSummary: string;
  reasons: AiTradeReasonFactor[];
  candlestickSignals: CandlestickTimeframeSignal[];
  diagnostic: AiTradeDiagnostic;
  aiDeepResearchThesis: string | null;
  invalidationTrigger: string;
  generatedAt: string;
}

export interface AiTradeScanSnapshot {
  generatedAt: string;
  minMovePct: number;
  preferredRatio: AiTradeRiskRatio;
  marketStatus: 'OPEN' | 'CLOSED';
  totalScannedSymbols: number;
  qualifyingSetupsCount: number;
  aiResearchStatus: 'LIVE_GEMINI' | 'KEY_REQUIRED' | 'ERROR';
  aiResearchModel: string | null;
  aiResearchError: string | null;
  fiiDiiDossier: AiTradeFiiDiiDossier;
  catalystFeed: AiCatalystFeedItem[];
  setups: AiTradeSetup[];
  sources: string[];
}


