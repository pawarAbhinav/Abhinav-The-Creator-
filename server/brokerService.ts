import crypto from 'crypto';
import type {
  BrokerCode,
  BrokerHoldingRow,
  BrokerOrderRow,
  BrokerPortfolioSnapshot,
  BrokerPositionRow,
  MarketInstrument,
} from '../src/shared/types';

export interface StoredVaultCredentials {
  apiKey: string;
  apiSecret?: string;
  // Zerodha daily OAuth session
  accessToken?: string;
  publicToken?: string;
  // Angel One daily SmartAPI session (MPIN & TOTP are NEVER stored!)
  jwtToken?: string;
  refreshToken?: string;
  feedToken?: string;
  clientCode?: string;
  clientName?: string;
}

export function resolveBrokerCode(brokerName: string): BrokerCode {
  const lower = String(brokerName || '').toLowerCase();
  if (lower.includes('zerodha') || lower.includes('kite')) return 'ZERODHA';
  if (lower.includes('angel')) return 'ANGEL_ONE';
  return 'OTHER';
}

export function getNextIstMorningResetIso(): string {
  // Indian brokers expire daily API tokens around 06:00 IST next trading morning
  const now = new Date();
  const istNow = new Date(now.getTime() + 330 * 60_000);
  const next = new Date(istNow);
  next.setUTCHours(6, 0, 0, 0);
  if (next.getTime() <= istNow.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return new Date(next.getTime() - 330 * 60_000).toISOString();
}

// ---------------------------------------------------------------------------
// ZERODHA KITE CONNECT v3
// ---------------------------------------------------------------------------

export function buildZerodhaLoginUrl(apiKey: string, stateNonce: string): string {
  const params = new URLSearchParams({
    v: '3',
    api_key: apiKey.trim(),
    redirect_params: `state=${stateNonce}`,
  });
  return `https://kite.zerodha.com/connect/login?${params.toString()}`;
}

export async function exchangeZerodhaRequestToken(params: {
  apiKey: string;
  apiSecret: string;
  requestToken: string;
}): Promise<{
  accessToken: string;
  publicToken: string;
  userId: string;
  userName: string;
  email: string;
}> {
  const { apiKey, apiSecret, requestToken } = params;
  const checksum = crypto
    .createHash('sha256')
    .update(`${apiKey.trim()}${requestToken.trim()}${apiSecret.trim()}`)
    .digest('hex');

  const body = new URLSearchParams({
    api_key: apiKey.trim(),
    request_token: requestToken.trim(),
    checksum,
  });

  const res = await fetch('https://api.kite.trade/session/token', {
    method: 'POST',
    headers: {
      'X-Kite-Version': '3',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  const json = (await res.json()) as {
    status?: string;
    message?: string;
    data?: {
      access_token?: string;
      public_token?: string;
      user_id?: string;
      user_name?: string;
      email?: string;
    };
  };

  if (!res.ok || json.status !== 'success' || !json.data?.access_token) {
    throw new Error(json.message || `Zerodha token exchange failed (${res.status}).`);
  }

  return {
    accessToken: json.data.access_token,
    publicToken: json.data.public_token || '',
    userId: json.data.user_id || '',
    userName: json.data.user_name || '',
    email: json.data.email || '',
  };
}

async function kiteGet<T>(path: string, apiKey: string, accessToken: string): Promise<T> {
  const res = await fetch(`https://api.kite.trade${path}`, {
    headers: {
      'X-Kite-Version': '3',
      Authorization: `token ${apiKey.trim()}:${accessToken.trim()}`,
    },
    signal: AbortSignal.timeout(8_000),
  });
  const json = (await res.json()) as { status?: string; message?: string; data?: T };
  if (!res.ok || json.status !== 'success') {
    throw new Error(json.message || `Zerodha API error (${res.status}) on ${path}`);
  }
  return json.data as T;
}

export async function fetchZerodhaPortfolio(params: {
  connectionId: string;
  apiKey: string;
  accessToken: string;
  clientCode: string;
  clientName: string | null;
}): Promise<BrokerPortfolioSnapshot> {
  const { connectionId, apiKey, accessToken, clientCode, clientName } = params;
  const [margins, holdingsRaw, positionsRaw, ordersRaw] = await Promise.all([
    kiteGet<{
      equity?: {
        available?: { cash?: number; live_balance?: number; collateral?: number };
        utilised?: { debits?: number };
      };
      commodity?: {
        available?: { cash?: number; live_balance?: number; collateral?: number };
        utilised?: { debits?: number };
      };
    }>('/user/margins', apiKey, accessToken),
    kiteGet<
      Array<{
        tradingsymbol: string;
        exchange: string;
        quantity: number;
        t1_quantity?: number;
        average_price: number;
        last_price: number;
        pnl: number;
      }>
    >('/portfolio/holdings', apiKey, accessToken).catch(() => []),
    kiteGet<{
      net?: Array<{
        tradingsymbol: string;
        exchange: string;
        product: string;
        quantity: number;
        average_price: number;
        last_price: number;
        pnl: number;
      }>;
    }>('/portfolio/positions', apiKey, accessToken).catch(() => ({ net: [] })),
    kiteGet<
      Array<{
        order_id: string;
        tradingsymbol: string;
        exchange: string;
        transaction_type: string;
        quantity: number;
        price: number;
        average_price?: number;
        status: string;
        order_timestamp: string;
      }>
    >('/orders', apiKey, accessToken).catch(() => []),
  ]);

  const eqAvail = margins?.equity?.available;
  const commAvail = margins?.commodity?.available;
  const availableCashINR = Number(
    ((eqAvail?.live_balance ?? eqAvail?.cash ?? 0) + (commAvail?.live_balance ?? 0)).toFixed(2)
  );
  const utilizedMarginINR = Number(
    ((margins?.equity?.utilised?.debits ?? 0) + (margins?.commodity?.utilised?.debits ?? 0)).toFixed(2)
  );
  const collateralINR = Number(
    ((eqAvail?.collateral ?? 0) + (commAvail?.collateral ?? 0)).toFixed(2)
  );

  const holdings: BrokerHoldingRow[] = holdingsRaw.map((h) => ({
    tradingsymbol: h.tradingsymbol,
    exchange: h.exchange,
    quantity: Number(h.quantity || 0) + Number(h.t1_quantity || 0),
    averagePrice: Number(h.average_price || 0),
    lastPrice: Number(h.last_price || 0),
    pnl: Number(h.pnl || 0),
  }));

  const positions: BrokerPositionRow[] = (positionsRaw?.net ?? [])
    .filter((p) => Number(p.quantity || 0) !== 0)
    .map((p) => ({
      tradingsymbol: p.tradingsymbol,
      exchange: p.exchange,
      product: p.product || 'MIS',
      quantity: Number(p.quantity || 0),
      averagePrice: Number(p.average_price || 0),
      lastPrice: Number(p.last_price || 0),
      pnl: Number(p.pnl || 0),
    }));

  const orders: BrokerOrderRow[] = ordersRaw.slice(0, 30).map((o) => ({
    orderId: String(o.order_id),
    tradingsymbol: o.tradingsymbol,
    exchange: o.exchange,
    side: o.transaction_type === 'SELL' ? 'SELL' : 'BUY',
    quantity: Number(o.quantity || 0),
    price: Number(o.average_price || o.price || 0),
    status: o.status || 'UNKNOWN',
    orderTimestamp: o.order_timestamp || '',
  }));

  return {
    connectionId,
    brokerCode: 'ZERODHA',
    brokerLabel: 'Zerodha Kite Connect',
    clientCode,
    clientName,
    fetchedAt: new Date().toISOString(),
    availableCashINR,
    utilizedMarginINR,
    collateralINR,
    holdings,
    positions,
    orders,
  };
}

export async function placeZerodhaOrder(params: {
  apiKey: string;
  accessToken: string;
  exchange: string;
  tradingsymbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  price?: number;
  product?: 'MIS' | 'NRML' | 'CNC';
}): Promise<{ orderId: string }> {
  const body = new URLSearchParams({
    exchange: params.exchange,
    tradingsymbol: params.tradingsymbol,
    transaction_type: params.side,
    quantity: String(Math.max(1, Math.round(params.quantity))),
    product: params.product || (params.exchange === 'NSE' || params.exchange === 'BSE' ? 'CNC' : 'NRML'),
    order_type: params.orderType,
    validity: 'DAY',
  });
  if (params.orderType === 'LIMIT' && params.price && params.price > 0) {
    body.set('price', String(Number(params.price.toFixed(2))));
  }

  const res = await fetch('https://api.kite.trade/orders/regular', {
    method: 'POST',
    headers: {
      'X-Kite-Version': '3',
      Authorization: `token ${params.apiKey.trim()}:${params.accessToken.trim()}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json()) as {
    status?: string;
    message?: string;
    data?: { order_id?: string };
  };
  if (!res.ok || json.status !== 'success' || !json.data?.order_id) {
    throw new Error(json.message || `Zerodha order rejected (${res.status}).`);
  }
  return { orderId: String(json.data.order_id) };
}

export async function logoutZerodhaSession(apiKey: string, accessToken: string): Promise<void> {
  const qs = new URLSearchParams({
    api_key: apiKey.trim(),
    access_token: accessToken.trim(),
  });
  await fetch(`https://api.kite.trade/session/token?${qs.toString()}`, {
    method: 'DELETE',
    headers: { 'X-Kite-Version': '3' },
    signal: AbortSignal.timeout(6_000),
  }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// ANGEL ONE SMARTAPI v1
// ---------------------------------------------------------------------------

function angelHeaders(apiKey: string, jwtToken?: string): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-UserType': 'USER',
    'X-SourceID': 'WEB',
    'X-ClientLocalIP': '127.0.0.1',
    'X-ClientPublicIP': '127.0.0.1',
    'X-MACAddress': '00:00:00:00:00:00',
    'X-PrivateKey': apiKey.trim(),
  };
  if (jwtToken) {
    h['Authorization'] = `Bearer ${jwtToken.trim()}`;
  }
  return h;
}

export async function angelOneSessionLogin(params: {
  apiKey: string;
  clientCode: string;
  mpin: string;
  totp: string;
}): Promise<{
  jwtToken: string;
  refreshToken: string;
  feedToken: string;
  clientCode: string;
  clientName: string | null;
}> {
  const res = await fetch(
    'https://apiconnect.angelone.in/rest/auth/angelbroking/user/v1/loginByPassword',
    {
      method: 'POST',
      headers: angelHeaders(params.apiKey),
      body: JSON.stringify({
        clientcode: params.clientCode.trim().toUpperCase(),
        password: params.mpin.trim(),
        totp: params.totp.trim(),
        state: 'live',
      }),
      signal: AbortSignal.timeout(10_000),
    }
  );
  const json = (await res.json()) as {
    status?: boolean;
    message?: string;
    data?: {
      jwtToken?: string;
      refreshToken?: string;
      feedToken?: string;
    };
  };
  if (!res.ok || !json.status || !json.data?.jwtToken) {
    throw new Error(json.message || `Angel One login failed (${res.status}). Check Client Code, MPIN & TOTP.`);
  }

  let clientName: string | null = null;
  try {
    const profRes = await fetch(
      'https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/getProfile',
      {
        headers: angelHeaders(params.apiKey, json.data.jwtToken),
        signal: AbortSignal.timeout(6_000),
      }
    );
    if (profRes.ok) {
      const profJson = (await profRes.json()) as { data?: { name?: string } };
      if (profJson.data?.name) clientName = profJson.data.name;
    }
  } catch {
    // optional profile name enrichment
  }

  return {
    jwtToken: json.data.jwtToken,
    refreshToken: json.data.refreshToken || '',
    feedToken: json.data.feedToken || '',
    clientCode: params.clientCode.trim().toUpperCase(),
    clientName,
  };
}

export async function fetchAngelOnePortfolio(params: {
  connectionId: string;
  apiKey: string;
  jwtToken: string;
  clientCode: string;
  clientName: string | null;
}): Promise<BrokerPortfolioSnapshot> {
  const { connectionId, apiKey, jwtToken, clientCode, clientName } = params;
  const h = angelHeaders(apiKey, jwtToken);

  const [rmsRes, holdRes, posRes, ordRes] = await Promise.all([
    fetch('https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/getRMS', {
      headers: h,
      signal: AbortSignal.timeout(8_000),
    }),
    fetch('https://apiconnect.angelone.in/rest/secure/angelbroking/portfolio/v1/getAllHolding', {
      headers: h,
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null),
    fetch('https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getPosition', {
      headers: h,
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null),
    fetch('https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/getOrderBook', {
      headers: h,
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null),
  ]);

  const rmsJson = (await rmsRes.json()) as {
    status?: boolean;
    message?: string;
    data?: {
      availablecash?: string | number;
      net?: string | number;
      utiliseddebits?: string | number;
      collateral?: string | number;
    };
  };
  if (!rmsRes.ok || !rmsJson.status) {
    throw new Error(rmsJson.message || `Angel One session error (${rmsRes.status}). Re-login with TOTP.`);
  }

  const holdJson = holdRes && holdRes.ok ? ((await holdRes.json()) as { data?: { holdings?: Array<Record<string, unknown>> } }) : {};
  const posJson = posRes && posRes.ok ? ((await posRes.json()) as { data?: Array<Record<string, unknown>> }) : {};
  const ordJson = ordRes && ordRes.ok ? ((await ordRes.json()) as { data?: Array<Record<string, unknown>> }) : {};

  const holdings: BrokerHoldingRow[] = (holdJson?.data?.holdings ?? []).map((item) => ({
    tradingsymbol: String(item.tradingsymbol || ''),
    exchange: String(item.exchange || 'NSE'),
    quantity: Number(item.quantity || 0),
    averagePrice: Number(item.averageprice || 0),
    lastPrice: Number(item.ltp || 0),
    pnl: Number(item.profitandloss || 0),
  }));

  const positions: BrokerPositionRow[] = (Array.isArray(posJson?.data) ? posJson.data : [])
    .filter((p) => Number(p.netqty || 0) !== 0)
    .map((p) => ({
      tradingsymbol: String(p.tradingsymbol || ''),
      exchange: String(p.exchange || 'NFO'),
      product: String(p.producttype || 'INTRADAY'),
      quantity: Number(p.netqty || 0),
      averagePrice: Number(p.netprice || p.buyavgprice || 0),
      lastPrice: Number(p.ltp || 0),
      pnl: Number(p.pnl || 0),
    }));

  const orders: BrokerOrderRow[] = (Array.isArray(ordJson?.data) ? ordJson.data : [])
    .slice(0, 30)
    .map((o) => ({
      orderId: String(o.orderid || ''),
      tradingsymbol: String(o.tradingsymbol || ''),
      exchange: String(o.exchange || 'NSE'),
      side: String(o.transactiontype || 'BUY') === 'SELL' ? 'SELL' : 'BUY',
      quantity: Number(o.quantity || 0),
      price: Number(o.averageprice || o.price || 0),
      status: String(o.orderstatus || o.status || 'UNKNOWN'),
      orderTimestamp: String(o.updatetime || ''),
    }));

  return {
    connectionId,
    brokerCode: 'ANGEL_ONE',
    brokerLabel: 'Angel One SmartAPI',
    clientCode,
    clientName,
    fetchedAt: new Date().toISOString(),
    availableCashINR: Number(Number(rmsJson.data?.availablecash ?? rmsJson.data?.net ?? 0).toFixed(2)),
    utilizedMarginINR: Number(Number(rmsJson.data?.utiliseddebits ?? 0).toFixed(2)),
    collateralINR: Number(Number(rmsJson.data?.collateral ?? 0).toFixed(2)),
    holdings,
    positions,
    orders,
  };
}

export async function searchAngelOneScripToken(params: {
  apiKey: string;
  jwtToken: string;
  exchange: string;
  searchScrip: string;
}): Promise<{ tradingsymbol: string; symboltoken: string } | null> {
  const res = await fetch(
    'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/searchScrip',
    {
      method: 'POST',
      headers: angelHeaders(params.apiKey, params.jwtToken),
      body: JSON.stringify({
        exchange: params.exchange,
        searchscrip: params.searchScrip,
      }),
      signal: AbortSignal.timeout(8_000),
    }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    status?: boolean;
    data?: Array<{ tradingsymbol?: string; symboltoken?: string }>;
  };
  const first = json?.data?.[0];
  if (!first?.tradingsymbol || !first?.symboltoken) return null;
  return {
    tradingsymbol: first.tradingsymbol,
    symboltoken: String(first.symboltoken),
  };
}

export async function placeAngelOneOrder(params: {
  apiKey: string;
  jwtToken: string;
  exchange: string;
  tradingsymbol: string;
  symboltoken: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  price?: number;
  producttype?: 'INTRADAY' | 'CARRYFORWARD' | 'DELIVERY';
}): Promise<{ orderId: string }> {
  const producttype =
    params.producttype ||
    (params.exchange === 'NSE' || params.exchange === 'BSE' ? 'DELIVERY' : 'CARRYFORWARD');

  const res = await fetch(
    'https://apiconnect.angelone.in/rest/secure/angelbroking/order/v1/placeOrder',
    {
      method: 'POST',
      headers: angelHeaders(params.apiKey, params.jwtToken),
      body: JSON.stringify({
        variety: 'NORMAL',
        tradingsymbol: params.tradingsymbol,
        symboltoken: params.symboltoken,
        transactiontype: params.side,
        exchange: params.exchange,
        ordertype: params.orderType,
        producttype,
        duration: 'DAY',
        price: params.orderType === 'LIMIT' && params.price ? String(params.price.toFixed(2)) : '0',
        squareoff: '0',
        stoploss: '0',
        quantity: String(Math.max(1, Math.round(params.quantity))),
      }),
      signal: AbortSignal.timeout(10_000),
    }
  );
  const json = (await res.json()) as {
    status?: boolean;
    message?: string;
    data?: { orderid?: string; uniqueorderid?: string };
  };
  if (!res.ok || !json.status || !json.data?.orderid) {
    throw new Error(json.message || `Angel One order rejected (${res.status}).`);
  }
  return { orderId: String(json.data.orderid) };
}

export async function logoutAngelOneSession(params: {
  apiKey: string;
  jwtToken: string;
  clientCode: string;
}): Promise<void> {
  await fetch('https://apiconnect.angelone.in/rest/secure/angelbroking/user/v1/logout', {
    method: 'POST',
    headers: angelHeaders(params.apiKey, params.jwtToken),
    body: JSON.stringify({ clientcode: params.clientCode }),
    signal: AbortSignal.timeout(6_000),
  }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// CANONICAL INDIAN EXCHANGE SYMBOL / OPTION MAPPER
// ---------------------------------------------------------------------------

function formatExpiryYYMMM(expiryRaw?: string): { yyMMM: string; ddMMMYY: string } {
  const now = new Date();
  const fallbackYear = String(now.getUTCFullYear()).slice(-2);
  const fallbackMonth = now.toLocaleString('en-US', { month: 'short' }).toUpperCase();
  if (!expiryRaw) {
    return { yyMMM: `${fallbackYear}${fallbackMonth}`, ddMMMYY: `28${fallbackMonth}${fallbackYear}` };
  }
  const m = expiryRaw.toUpperCase().match(/(\d{1,2})\s+([A-Z]{3})\s+(\d{2,4})/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mon = m[2];
    const yy = m[3].slice(-2);
    return { yyMMM: `${yy}${mon}`, ddMMMYY: `${dd}${mon}${yy}` };
  }
  return { yyMMM: `${fallbackYear}${fallbackMonth}`, ddMMMYY: `28${fallbackMonth}${fallbackYear}` };
}

export function mapInstrumentToBrokerOrder(
  inst: MarketInstrument,
  optionTag?: string
): {
  exchange: 'NSE' | 'BSE' | 'NFO' | 'BFO' | 'MCX' | 'CDS';
  kiteTradingSymbol: string;
  angelSearchTerm: string;
} {
  const sym = inst.symbol.toUpperCase();
  const base = sym.replace(/_FUT$/, '');
  const kiteBase = base === 'NIFTY50' ? 'NIFTY' : base;

  const isBseIndex = base === 'SENSEX' || base === 'BANKEX';
  const isMcx = inst.exchange === 'MCX' || sym.startsWith('MCX');
  const isCds = inst.exchange === 'NSE-CDS';

  if (optionTag) {
    // e.g. "25700 CE (03 DEC 2026)"
    const optMatch = optionTag.toUpperCase().match(/([\d.]+)\s+(CE|PE)(?:\s+\(([^)]+)\))?/);
    if (optMatch) {
      const strikeStr = optMatch[1].replace(/\.0+$/, '');
      const optType = optMatch[2];
      const expParts = formatExpiryYYMMM(optMatch[3]);
      const exchange = isBseIndex ? 'BFO' : isMcx ? 'MCX' : isCds ? 'CDS' : 'NFO';
      const cleanMcx = kiteBase.replace(/^MCX/, '').replace('NATGAS', 'NATURALGAS');
      const root = isMcx ? cleanMcx : kiteBase;
      return {
        exchange,
        kiteTradingSymbol: `${root}${expParts.yyMMM}${strikeStr}${optType}`,
        angelSearchTerm: `${root} ${strikeStr} ${optType}`,
      };
    }
  }

  if (isMcx) {
    const root = kiteBase.replace(/^MCX/, '').replace('NATGAS', 'NATURALGAS');
    const exp = formatExpiryYYMMM();
    return {
      exchange: 'MCX',
      kiteTradingSymbol: `${root}${exp.yyMMM}FUT`,
      angelSearchTerm: `${root} FUT`,
    };
  }

  if (isCds) {
    const exp = formatExpiryYYMMM();
    return {
      exchange: 'CDS',
      kiteTradingSymbol: `${kiteBase}${exp.yyMMM}FUT`,
      angelSearchTerm: `${kiteBase} FUT`,
    };
  }

  if (sym.endsWith('_FUT') || inst.assetClass === 'FNO') {
    const exp = formatExpiryYYMMM();
    const exchange = isBseIndex ? 'BFO' : 'NFO';
    return {
      exchange,
      kiteTradingSymbol: `${kiteBase}${exp.yyMMM}FUT`,
      angelSearchTerm: `${kiteBase} FUT`,
    };
  }

  return {
    exchange: inst.exchange === 'BSE' ? 'BSE' : 'NSE',
    kiteTradingSymbol: kiteBase,
    angelSearchTerm: `${kiteBase}-EQ`,
  };
}
