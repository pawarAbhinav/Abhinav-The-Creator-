import zlib from 'zlib';
import type {
  CommodityMarketFlowItem,
  DerivativeFuturesSummary,
  DerivativesBuildup,
  InstitutionalDeepSnapshot,
  ParticipantCategory,
  ParticipantDerivativesRow,
  ParticipantSessionSnapshot,
  StockDealZoneSummary,
  StockInstitutionalDeal,
  StrikeFlowRow,
  SupplyDemandZone,
  UnderlyingSupplyDemandDetail,
} from '../src/shared/types';
import { getLiveFiiDiiData } from './fiiDiiService';

const WEB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/csv, text/html, */*;q=0.9',
};

const DEEP_CACHE_TTL_MS = 180_000;

interface BhavRow {
  tradeDate: string;
  finInstrmTp: 'IDF' | 'STF' | 'IDO' | 'STO';
  symbol: string;
  expiry: string;
  strikePrice: number;
  optionType: 'CE' | 'PE' | '';
  contractName: string;
  highPrice: number;
  lowPrice: number;
  closePrice: number;
  prevClose: number;
  underlyingPrice: number;
  settlementPrice: number;
  openInterest: number;
  oiChange: number;
  volumeContracts: number;
  tradingValueCr: number;
  lotSize: number;
}

interface ParsedBhavStore {
  tradeDate: string;
  fetchedAt: number;
  bySymbol: Map<string, BhavRow[]>;
}

let cachedBhavStore: ParsedBhavStore | null = null;
let bhavFetchInFlight: Promise<ParsedBhavStore | null> | null = null;

let cachedDeepSnapshot: { data: InstitutionalDeepSnapshot; expiresAt: number } | null = null;
let deepFetchInFlight: Promise<InstitutionalDeepSnapshot> | null = null;

const SYMBOL_TO_BHAV: Record<string, string> = {
  NIFTY50: 'NIFTY',
  NIFTY: 'NIFTY',
  NIFTY_FUT: 'NIFTY',
  BANKNIFTY: 'BANKNIFTY',
  BANKNIFTY_FUT: 'BANKNIFTY',
  FINNIFTY: 'FINNIFTY',
  FINNIFTY_FUT: 'FINNIFTY',
  MIDCPNIFTY: 'MIDCPNIFTY',
  MIDCPNIFTY_FUT: 'MIDCPNIFTY',
  NIFTYNXT50: 'NIFTYNXT50',
  RELIANCE_FUT: 'RELIANCE',
  TCS_FUT: 'TCS',
  HDFCBANK_FUT: 'HDFCBANK',
};

const BHAV_TO_DISPLAY: Record<string, string> = {
  NIFTY: 'NIFTY50',
  BANKNIFTY: 'BANKNIFTY',
  FINNIFTY: 'FINNIFTY',
  MIDCPNIFTY: 'MIDCPNIFTY',
  NIFTYNXT50: 'NIFTYNXT50',
};

const FII_KEYWORDS = [
  'MORGAN STANLEY',
  'GOLDMAN SACHS',
  'CITIGROUP',
  'MERRILL LYNCH',
  'BOFA',
  'NOMURA',
  'JPMORGAN',
  'JP MORGAN',
  'UBS ',
  'CLSA',
  'COPTHALL',
  'ELARA',
  'SOCIETE GENERALE',
  'BNP PARIBAS',
  'HSBC',
  'DEUTSCHE BANK',
  'CREDIT SUISSE',
  'BARCLAYS',
  'MACQUARIE',
  'FOREIGN',
  'MAURITIUS',
  'SINGAPORE PTE',
  ' PTE',
  'LP',
  'LLC',
  'INC',
  'FPI',
  'FII',
  'VANGUARD',
  'BLACKROCK',
  'FIDELITY',
  'NORDEA',
  'NORGES',
  'ABU DHABI',
  'GIC ',
  'TEMASEK',
];

const DII_KEYWORDS = [
  'MUTUAL FUND',
  ' MF',
  'HDFC ',
  'SBI ',
  'ICICI PRUDENTIAL',
  'NIPPON',
  'KOTAK',
  'AXIS ',
  'MIRAE',
  'DSP ',
  'MOTILAL OSWAL',
  'QUANT ',
  'PARAG PARIKH',
  'EDELWEISS',
  'ADITYA BIRLA',
  'UTI ',
  'TATA MUTUAL',
  'CANARA ROBECO',
  'BANDHAN',
  'OLD BRIDGE',
  'STALLION ASSET',
  'INSURANCE',
  'LIC ',
  'LIFE INSURANCE',
  'AIF',
  'PMS',
  'ASSET MANAGEMENT',
  'AMC',
  'ALTERNATE',
];

function classifyParticipantName(clientName: string): 'FII' | 'DII' | 'PRO_HNI' {
  const upper = clientName.toUpperCase();
  if (FII_KEYWORDS.some((kw) => upper.includes(kw))) return 'FII';
  if (DII_KEYWORDS.some((kw) => upper.includes(kw))) return 'DII';
  return 'PRO_HNI';
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toNum(v: string | number | undefined | null): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (!v) return 0;
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function formatDisplayDate(ymd: string): string {
  try {
    const d = new Date(`${ymd}T00:00:00+05:30`);
    return d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return ymd;
  }
}

function getTodayIstYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getRecentWeekdays(maxDays = 10): Array<{ ymd: string; ddmmyyyy: string; yyyymmdd: string }> {
  const results: Array<{ ymd: string; ddmmyyyy: string; yyyymmdd: string }> = [];
  const nowIstStr = getTodayIstYmd();
  const baseMs = new Date(`${nowIstStr}T12:00:00+05:30`).getTime();

  for (let offset = 0; offset < 16 && results.length < maxDays; offset++) {
    const dt = new Date(baseMs - offset * 86_400_000);
    const dayStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
    }).format(dt);
    if (dayStr === 'Sat' || dayStr === 'Sun') continue;
    const ymd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
    const [yyyy, mm, dd] = ymd.split('-');
    results.push({
      ymd,
      ddmmyyyy: `${dd}${mm}${yyyy}`,
      yyyymmdd: `${yyyy}${mm}${dd}`,
    });
  }
  return results;
}

function parseParticipantCsv(csv: string): ParticipantDerivativesRow[] {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const headerIdx = lines.findIndex((l) => l.toLowerCase().startsWith('client type'));
  if (headerIdx === -1) return [];

  const rows: ParticipantDerivativesRow[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 15) continue;
    const rawCat = cols[0].trim();
    let clientType: ParticipantCategory | null = null;
    if (/^fii$/i.test(rawCat)) clientType = 'FII';
    else if (/^dii$/i.test(rawCat)) clientType = 'DII';
    else if (/^pro$/i.test(rawCat)) clientType = 'Pro';
    else if (/^client$/i.test(rawCat)) clientType = 'Client';
    else if (/^total$/i.test(rawCat)) clientType = 'TOTAL';
    if (!clientType) continue;

    const futureIndexLong = toNum(cols[1]);
    const futureIndexShort = toNum(cols[2]);
    const futureStockLong = toNum(cols[3]);
    const futureStockShort = toNum(cols[4]);
    const optionIndexCallLong = toNum(cols[5]);
    const optionIndexPutLong = toNum(cols[6]);
    const optionIndexCallShort = toNum(cols[7]);
    const optionIndexPutShort = toNum(cols[8]);
    const optionStockCallLong = toNum(cols[9]);
    const optionStockPutLong = toNum(cols[10]);
    const optionStockCallShort = toNum(cols[11]);
    const optionStockPutShort = toNum(cols[12]);
    const totalLongContracts = toNum(cols[13]);
    const totalShortContracts = toNum(cols[14]);

    rows.push({
      clientType,
      futureIndexLong,
      futureIndexShort,
      futureIndexNet: futureIndexLong - futureIndexShort,
      futureStockLong,
      futureStockShort,
      futureStockNet: futureStockLong - futureStockShort,
      optionIndexCallLong,
      optionIndexCallShort,
      optionIndexPutLong,
      optionIndexPutShort,
      optionStockCallLong,
      optionStockCallShort,
      optionStockPutLong,
      optionStockPutShort,
      totalLongContracts,
      totalShortContracts,
      totalNetContracts: totalLongContracts - totalShortContracts,
    });
  }

  // Order cleanly: FII, DII, Pro, Client, TOTAL
  const order: Record<ParticipantCategory, number> = {
    FII: 0,
    DII: 1,
    Pro: 2,
    Client: 3,
    TOTAL: 4,
  };
  return rows.sort((a, b) => order[a.clientType] - order[b.clientType]);
}

interface NiftyTraderFnoLive {
  asOfYmd: string;
  idxFutLong: number;
  idxFutShort: number;
  idxFutNet: number;
  idxFutOiValueCr: number;
  stkFutLong: number;
  stkFutShort: number;
  stkFutNet: number;
  stkFutOiValueCr: number;
  callLongChg: number;
  callShortChg: number;
  putLongChg: number;
  putShortChg: number;
}

async function fetchNiftyTraderFnoLive(): Promise<NiftyTraderFnoLive | null> {
  try {
    const html = await fetch('https://www.niftytrader.in/fii-dii-data', {
      headers: WEB_HEADERS,
      signal: AbortSignal.timeout(5000),
    }).then((r) => (r.ok ? r.text() : ''));
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (!match?.[1]) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fnoLive = (JSON.parse(match[1]) as any)?.props?.pageProps?.fnoLive;
    if (!fnoLive || !Array.isArray(fnoLive.futures)) return null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const idxFut = fnoLive.futures.find((f: any) => String(f?.name).toLowerCase().includes('index'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stkFut = fnoLive.futures.find((f: any) => String(f?.name).toLowerCase().includes('stock'));
    const asOfRaw = String(fnoLive.asOf || '');
    const asOfYmd = /^\d{4}-\d{2}-\d{2}/.test(asOfRaw) ? asOfRaw.slice(0, 10) : getTodayIstYmd();

    return {
      asOfYmd,
      idxFutLong: toNum(idxFut?.longContracts),
      idxFutShort: toNum(idxFut?.shortContracts),
      idxFutNet: toNum(idxFut?.net),
      idxFutOiValueCr: toNum(idxFut?.oiValue),
      stkFutLong: toNum(stkFut?.longContracts),
      stkFutShort: toNum(stkFut?.shortContracts),
      stkFutNet: toNum(stkFut?.net),
      stkFutOiValueCr: toNum(stkFut?.oiValue),
      callLongChg: toNum(fnoLive?.optionDeltas?.callLong ?? fnoLive?.options?.calls?.long?.value),
      callShortChg: toNum(fnoLive?.optionDeltas?.callShort ?? fnoLive?.options?.calls?.short?.value),
      putLongChg: toNum(fnoLive?.optionDeltas?.putLong ?? fnoLive?.options?.puts?.long?.value),
      putShortChg: toNum(fnoLive?.optionDeltas?.putShort ?? fnoLive?.options?.puts?.short?.value),
    };
  } catch {
    return null;
  }
}

async function fetchParticipantSessions(
  fiiDiiRecords: Array<{
    date: string;
    fiiNetCr: number;
    diiNetCr: number;
    fiiIndexFuturesCr: number | null;
    fiiIndexOptionsCr: number | null;
    fiiStockFuturesCr: number | null;
    fiiStockOptionsCr: number | null;
  }>
): Promise<ParticipantSessionSnapshot[]> {
  const days = getRecentWeekdays(9);
  const fnoByDate = new Map(fiiDiiRecords.map((r) => [r.date, r]));

  const [fetched, ntLive] = await Promise.all([
    Promise.all(
      days.map(async (d): Promise<ParticipantSessionSnapshot | null> => {
        try {
          const [oiRes, volRes] = await Promise.all([
            fetch(`https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_${d.ddmmyyyy}.csv`, {
              headers: WEB_HEADERS,
              signal: AbortSignal.timeout(3500),
            }),
            fetch(`https://nsearchives.nseindia.com/content/nsccl/fao_participant_vol_${d.ddmmyyyy}.csv`, {
              headers: WEB_HEADERS,
              signal: AbortSignal.timeout(3500),
            }),
          ]);
          if (!oiRes.ok) return null;
          const oiCsv = await oiRes.text();
          const openInterest = parseParticipantCsv(oiCsv);
          if (openInterest.length === 0) return null;

          let tradingVolume: ParticipantDerivativesRow[] = [];
          if (volRes.ok) {
            tradingVolume = parseParticipantCsv(await volRes.text());
          }

          const matchedMc = fnoByDate.get(d.ymd) ?? null;
          return {
            date: d.ymd,
            displayDate: formatDisplayDate(d.ymd),
            openInterest,
            tradingVolume,
            turnoverCr: matchedMc
              ? {
                  fiiCashNetCr: matchedMc.fiiNetCr,
                  diiCashNetCr: matchedMc.diiNetCr,
                  fiiIndexFuturesCr: matchedMc.fiiIndexFuturesCr,
                  fiiIndexOptionsCr: matchedMc.fiiIndexOptionsCr,
                  fiiStockFuturesCr: matchedMc.fiiStockFuturesCr,
                  fiiStockOptionsCr: matchedMc.fiiStockOptionsCr,
                }
              : null,
          };
        } catch {
          return null;
        }
      })
    ),
    fetchNiftyTraderFnoLive(),
  ]);

  const nseSessions = fetched
    .filter((x): x is ParticipantSessionSnapshot => x !== null)
    .slice(0, 6);

  if (nseSessions.length > 0) {
    if (ntLive && nseSessions[0].date === ntLive.asOfYmd) {
      nseSessions[0].fiiOptionDeltas = {
        callLongChg: ntLive.callLongChg,
        callShortChg: ntLive.callShortChg,
        putLongChg: ntLive.putLongChg,
        putShortChg: ntLive.putShortChg,
        indexFutOiValueCr: ntLive.idxFutOiValueCr,
        stockFutOiValueCr: ntLive.stkFutOiValueCr,
      };
    }
    return nseSessions;
  }

  // Live fallback using NiftyTrader Exchange FII F&O OI + Moneycontrol F&O Segment Turnover
  const fallbackDates = Array.from(
    new Set([
      ...(ntLive ? [ntLive.asOfYmd] : []),
      ...fiiDiiRecords.slice(0, 6).map((r) => r.date),
    ])
  )
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 6);

  return fallbackDates.map((ymd, idx) => {
    const matchedMc = fnoByDate.get(ymd) ?? null;
    const isNtSession = Boolean(ntLive && (ymd === ntLive.asOfYmd || idx === 0));
    const idxLong = isNtSession && ntLive ? ntLive.idxFutLong : 0;
    const idxShort = isNtSession && ntLive ? ntLive.idxFutShort : 0;
    const stkLong = isNtSession && ntLive ? ntLive.stkFutLong : 0;
    const stkShort = isNtSession && ntLive ? ntLive.stkFutShort : 0;

    const fiiRow: ParticipantDerivativesRow = {
      clientType: 'FII',
      futureIndexLong: idxLong,
      futureIndexShort: idxShort,
      futureIndexNet: idxLong - idxShort,
      futureStockLong: stkLong,
      futureStockShort: stkShort,
      futureStockNet: stkLong - stkShort,
      optionIndexCallLong: isNtSession && ntLive ? ntLive.callLongChg : 0,
      optionIndexCallShort: isNtSession && ntLive ? ntLive.callShortChg : 0,
      optionIndexPutLong: isNtSession && ntLive ? ntLive.putLongChg : 0,
      optionIndexPutShort: isNtSession && ntLive ? ntLive.putShortChg : 0,
      optionStockCallLong: 0,
      optionStockCallShort: 0,
      optionStockPutLong: 0,
      optionStockPutShort: 0,
      totalLongContracts: idxLong + stkLong,
      totalShortContracts: idxShort + stkShort,
      totalNetContracts: idxLong - idxShort + (stkLong - stkShort),
    };

    return {
      date: ymd,
      displayDate: formatDisplayDate(ymd),
      openInterest: [fiiRow],
      tradingVolume: [fiiRow],
      turnoverCr: matchedMc
        ? {
            fiiCashNetCr: matchedMc.fiiNetCr,
            diiCashNetCr: matchedMc.diiNetCr,
            fiiIndexFuturesCr: matchedMc.fiiIndexFuturesCr,
            fiiIndexOptionsCr: matchedMc.fiiIndexOptionsCr,
            fiiStockFuturesCr: matchedMc.fiiStockFuturesCr,
            fiiStockOptionsCr: matchedMc.fiiStockOptionsCr,
          }
        : null,
      fiiOptionDeltas:
        isNtSession && ntLive
          ? {
              callLongChg: ntLive.callLongChg,
              callShortChg: ntLive.callShortChg,
              putLongChg: ntLive.putLongChg,
              putShortChg: ntLive.putShortChg,
              indexFutOiValueCr: ntLive.idxFutOiValueCr,
              stockFutOiValueCr: ntLive.stkFutOiValueCr,
            }
          : null,
      sourceNote:
        'Live FII Index/Stock Futures Contracts & Daily Options OI Deltas via NiftyTrader + Moneycontrol Exchange F&O Turnover.',
    };
  });
}

let cachedDealsBundle: {
  data: { deals: StockInstitutionalDeal[]; zones: StockDealZoneSummary[] };
  expiresAt: number;
} | null = null;

function summarizeDealZones(deals: StockInstitutionalDeal[]): StockDealZoneSummary[] {
  const bySymbol = new Map<
    string,
    {
      symbol: string;
      companyName: string;
      buyValueCr: number;
      sellValueCr: number;
      buyQty: number;
      sellQty: number;
      buyNotionalINR: number;
      sellNotionalINR: number;
      fiiCount: number;
      diiCount: number;
      totalDeals: number;
    }
  >();

  for (const d of deals) {
    const cur = bySymbol.get(d.symbol) ?? {
      symbol: d.symbol,
      companyName: d.companyName,
      buyValueCr: 0,
      sellValueCr: 0,
      buyQty: 0,
      sellQty: 0,
      buyNotionalINR: 0,
      sellNotionalINR: 0,
      fiiCount: 0,
      diiCount: 0,
      totalDeals: 0,
    };
    if (d.side === 'BUY') {
      cur.buyValueCr += d.valueCr;
      cur.buyQty += d.quantity;
      cur.buyNotionalINR += d.quantity * d.priceINR;
    } else {
      cur.sellValueCr += d.valueCr;
      cur.sellQty += d.quantity;
      cur.sellNotionalINR += d.quantity * d.priceINR;
    }
    if (d.participantClass === 'FII') cur.fiiCount += 1;
    if (d.participantClass === 'DII') cur.diiCount += 1;
    cur.totalDeals += 1;
    bySymbol.set(d.symbol, cur);
  }

  return Array.from(bySymbol.values())
    .map((s) => ({
      symbol: s.symbol,
      companyName: s.companyName,
      buyValueCr: Number(s.buyValueCr.toFixed(2)),
      sellValueCr: Number(s.sellValueCr.toFixed(2)),
      netValueCr: Number((s.buyValueCr - s.sellValueCr).toFixed(2)),
      buyQty: s.buyQty,
      sellQty: s.sellQty,
      demandAvgPriceINR: s.buyQty > 0 ? Number((s.buyNotionalINR / s.buyQty).toFixed(2)) : null,
      supplyAvgPriceINR: s.sellQty > 0 ? Number((s.sellNotionalINR / s.sellQty).toFixed(2)) : null,
      fiiCount: s.fiiCount,
      diiCount: s.diiCount,
      totalDeals: s.totalDeals,
    }))
    .sort((a, b) => b.buyValueCr + b.sellValueCr - (a.buyValueCr + a.sellValueCr));
}

async function fetchChittorgarhBulkDeals(): Promise<StockInstitutionalDeal[]> {
  try {
    const todayIst = getTodayIstYmd();
    const [yrStr, moStr] = todayIst.split('-');
    const yr = Number(yrStr);
    const mo = Number(moStr);
    const fy = mo >= 4 ? `${yr}-${String((yr + 1) % 100).padStart(2, '0')}` : `${yr - 1}-${String(yr % 100).padStart(2, '0')}`;
    const url = `https://webnodejs.chittorgarh.com/cloud/report/data-read/119/1/${mo}/${yr}/${fy}/0/all/0?v=12-00`;

    const res = await fetch(url, {
      headers: {
        ...WEB_HEADERS,
        Origin: 'https://www.chittorgarh.com',
        Referer: 'https://www.chittorgarh.com/',
      },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as { reportTableData?: Array<Record<string, any>> };
    const rawRows = Array.isArray(json?.reportTableData) ? json.reportTableData : [];

    const out: StockInstitutionalDeal[] = [];
    for (let i = 0; i < rawRows.length && out.length < 250; i++) {
      const r = rawRows[i];
      const symbol = String(r.Symbol || '').trim().toUpperCase();
      const companyName = String(r['Security Name'] || symbol).trim();
      const clientName = String(r['Client Name'] || '').trim();
      const rawSide = String(r['Buy/Sell'] || '').toUpperCase();
      const side: 'BUY' | 'SELL' = rawSide.includes('SELL') ? 'SELL' : 'BUY';
      const quantity = Math.round(toNum(r['~Quantity_Traded'] ?? r['Quantity Traded']));
      const priceINR = Number(toNum(r['Trade Price / Wght. Avg. Price']).toFixed(2));
      const date = String(r['~input_date'] || r.Date || todayIst).trim();
      const remarks = r.Remarks && String(r.Remarks).trim() !== '-' ? String(r.Remarks).trim() : null;
      if (!symbol || quantity <= 0 || priceINR <= 0) continue;

      const valueCr = Number(((quantity * priceINR) / 1e7).toFixed(2));
      out.push({
        id: `CH-BULK-${symbol}-${date}-${i}-${side}`,
        dealType: valueCr >= 50 ? 'BLOCK' : 'BULK',
        exchange: 'NSE',
        date,
        symbol,
        companyName,
        clientName,
        participantClass: classifyParticipantName(clientName),
        side,
        quantity,
        priceINR,
        valueCr,
        remarks,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchNseBulkBlockDeals(forceRefresh = false): Promise<{
  deals: StockInstitutionalDeal[];
  zones: StockDealZoneSummary[];
}> {
  if (!forceRefresh && cachedDealsBundle && Date.now() < cachedDealsBundle.expiresAt) {
    return cachedDealsBundle.data;
  }

  const fetchCsv = async (url: string, dealType: 'BULK' | 'BLOCK'): Promise<StockInstitutionalDeal[]> => {
    try {
      const res = await fetch(url, {
        headers: WEB_HEADERS,
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) return [];
      const text = await res.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) return [];

      const out: StockInstitutionalDeal[] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        if (cols.length < 7) continue;
        const date = cols[0];
        const symbol = cols[1].toUpperCase();
        const companyName = cols[2];
        const clientName = cols[3];
        const side: 'BUY' | 'SELL' = cols[4].toUpperCase().includes('SELL') ? 'SELL' : 'BUY';
        const quantity = Math.round(toNum(cols[5]));
        const priceINR = Number(toNum(cols[6]).toFixed(2));
        const remarks = cols[7] && cols[7] !== '-' ? cols[7] : null;
        if (!symbol || quantity <= 0 || priceINR <= 0) continue;

        const valueCr = Number(((quantity * priceINR) / 1e7).toFixed(2));
        out.push({
          id: `${dealType}-${symbol}-${i}-${side}`,
          dealType,
          exchange: 'NSE',
          date,
          symbol,
          companyName,
          clientName,
          participantClass: classifyParticipantName(clientName),
          side,
          quantity,
          priceINR,
          valueCr,
          remarks,
        });
      }
      return out;
    } catch {
      return [];
    }
  };

  const [blockDeals, bulkDeals] = await Promise.all([
    fetchCsv('https://nsearchives.nseindia.com/content/equities/block.csv', 'BLOCK'),
    fetchCsv('https://nsearchives.nseindia.com/content/equities/bulk.csv', 'BULK'),
  ]);

  let deals = [...blockDeals, ...bulkDeals].sort((a, b) => b.valueCr - a.valueCr);
  if (deals.length === 0) {
    deals = await fetchChittorgarhBulkDeals();
    deals.sort((a, b) => {
      const cmp = b.date.localeCompare(a.date);
      return cmp !== 0 ? cmp : b.valueCr - a.valueCr;
    });
  }

  const result = { deals, zones: summarizeDealZones(deals) };
  if (deals.length > 0) {
    cachedDealsBundle = { data: result, expiresAt: Date.now() + DEEP_CACHE_TTL_MS };
  }
  return result;
}

function unzipSingleCsv(buf: Buffer): string | null {
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) return null;
  const compMethod = buf.readUInt16LE(8);
  const compSizeHeader = buf.readUInt32LE(18);
  const fnLen = buf.readUInt16LE(26);
  const exLen = buf.readUInt16LE(28);
  const dataOffset = 30 + fnLen + exLen;
  const cdOffset = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), dataOffset);
  const compSize =
    compSizeHeader > 0
      ? compSizeHeader
      : cdOffset > dataOffset
      ? cdOffset - dataOffset
      : buf.length - dataOffset;
  const slice = buf.subarray(dataOffset, dataOffset + compSize);
  const outBuf = compMethod === 8 ? zlib.inflateRawSync(slice) : slice;
  return outBuf.toString('utf8');
}

function classifyBuildup(priceChg: number, oiChg: number): DerivativesBuildup {
  if (oiChg === 0 && priceChg === 0) return 'NEUTRAL';
  if (priceChg >= 0 && oiChg > 0) return 'LONG_BUILDUP';
  if (priceChg < 0 && oiChg > 0) return 'SHORT_BUILDUP';
  if (priceChg >= 0 && oiChg < 0) return 'SHORT_COVERING';
  if (priceChg < 0 && oiChg < 0) return 'LONG_UNWINDING';
  return 'NEUTRAL';
}

async function loadBhavCopyStore(forceRefresh = false): Promise<ParsedBhavStore | null> {
  if (!forceRefresh && cachedBhavStore && Date.now() - cachedBhavStore.fetchedAt < DEEP_CACHE_TTL_MS) {
    return cachedBhavStore;
  }
  if (bhavFetchInFlight) return bhavFetchInFlight;

  bhavFetchInFlight = (async () => {
    const candidates = getRecentWeekdays(8);
    for (const d of candidates) {
      const url = `https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_${d.yyyymmdd}_F_0000.csv.zip`;
      try {
        const res = await fetch(url, {
          headers: WEB_HEADERS,
          signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) continue;
        const arrBuf = await res.arrayBuffer();
        const csv = unzipSingleCsv(Buffer.from(arrBuf));
        if (!csv) continue;

        const lines = csv.split(/\r?\n/);
        if (lines.length < 10) continue;
        const headers = lines[0].split(',').map((h) => h.trim());
        const idx = {
          tradDt: headers.indexOf('TradDt'),
          tp: headers.indexOf('FinInstrmTp'),
          sym: headers.indexOf('TckrSymb'),
          exp: headers.indexOf('XpryDt'),
          strk: headers.indexOf('StrkPric'),
          optTp: headers.indexOf('OptnTp'),
          nm: headers.indexOf('FinInstrmNm'),
          high: headers.indexOf('HghPric'),
          low: headers.indexOf('LwPric'),
          cls: headers.indexOf('ClsPric'),
          prevCls: headers.indexOf('PrvsClsgPric'),
          und: headers.indexOf('UndrlygPric'),
          sett: headers.indexOf('SttlmPric'),
          oi: headers.indexOf('OpnIntrst'),
          oiChg: headers.indexOf('ChngInOpnIntrst'),
          vol: headers.indexOf('TtlTradgVol'),
          val: headers.indexOf('TtlTrfVal'),
          lot: headers.indexOf('NewBrdLotQty'),
        };

        const bySymbol = new Map<string, BhavRow[]>();
        let tradeDate = d.ymd;

        for (let i = 1; i < lines.length; i++) {
          const line = lines[i];
          if (!line) continue;
          const cols = line.split(',');
          if (cols.length < 26) continue;
          const tp = cols[idx.tp] as BhavRow['finInstrmTp'];
          if (tp !== 'IDF' && tp !== 'STF' && tp !== 'IDO' && tp !== 'STO') continue;
          const sym = cols[idx.sym]?.trim().toUpperCase();
          if (!sym) continue;
          if (i === 1 && cols[idx.tradDt]) tradeDate = cols[idx.tradDt].trim();

          const optRaw = cols[idx.optTp]?.trim().toUpperCase();
          const row: BhavRow = {
            tradeDate: cols[idx.tradDt]?.trim() || tradeDate,
            finInstrmTp: tp,
            symbol: sym,
            expiry: cols[idx.exp]?.trim() || '',
            strikePrice: toNum(cols[idx.strk]),
            optionType: optRaw === 'CE' || optRaw === 'PE' ? optRaw : '',
            contractName: cols[idx.nm]?.trim() || '',
            highPrice: toNum(cols[idx.high]),
            lowPrice: toNum(cols[idx.low]),
            closePrice: toNum(cols[idx.cls]),
            prevClose: toNum(cols[idx.prevCls]),
            underlyingPrice: toNum(cols[idx.und]),
            settlementPrice: toNum(cols[idx.sett]),
            openInterest: toNum(cols[idx.oi]),
            oiChange: toNum(cols[idx.oiChg]),
            volumeContracts: toNum(cols[idx.vol]),
            tradingValueCr: Number((toNum(cols[idx.val]) / 1e7).toFixed(2)),
            lotSize: Math.max(1, Math.round(toNum(cols[idx.lot]))),
          };

          const arr = bySymbol.get(sym);
          if (arr) arr.push(row);
          else bySymbol.set(sym, [row]);
        }

        cachedBhavStore = {
          tradeDate,
          fetchedAt: Date.now(),
          bySymbol,
        };
        return cachedBhavStore;
      } catch {
        continue;
      }
    }
    return cachedBhavStore;
  })().finally(() => {
    bhavFetchInFlight = null;
  });

  return bhavFetchInFlight;
}

function inferStrikeStep(strikes: number[], spot: number): number {
  const uniq = Array.from(new Set(strikes)).sort((a, b) => a - b);
  if (uniq.length >= 2) {
    let minDiff = Infinity;
    for (let i = 1; i < uniq.length; i++) {
      const diff = Number((uniq[i] - uniq[i - 1]).toFixed(2));
      if (diff > 0 && diff < minDiff) minDiff = diff;
    }
    if (Number.isFinite(minDiff) && minDiff > 0) return minDiff;
  }
  if (spot > 35000) return 100;
  if (spot > 10000) return 50;
  if (spot > 2000) return 20;
  if (spot > 500) return 10;
  return 5;
}

function computeZonesAndStrikesFromOptionMap(
  strikeMap: Map<
    number,
    {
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
    }
  >,
  spotPrice: number
): {
  strikes: StrikeFlowRow[];
  supplyZones: SupplyDemandZone[];
  demandZones: SupplyDemandZone[];
  maxPainStrike: number;
  pcrByOI: number;
  pcrByVolume: number;
  totalCallValueCr: number;
  totalPutValueCr: number;
} {
  const allStrikes = Array.from(strikeMap.keys()).sort((a, b) => a - b);
  const step = inferStrikeStep(allStrikes, spotPrice);
  const halfBand = Number((step * 0.35).toFixed(2));

  let totalCallOI = 0;
  let totalPutOI = 0;
  let totalCallVol = 0;
  let totalPutVol = 0;
  let totalCallVal = 0;
  let totalPutVal = 0;

  for (const v of strikeMap.values()) {
    totalCallOI += v.callOI;
    totalPutOI += v.putOI;
    totalCallVol += v.callVolume;
    totalPutVol += v.putVolume;
    totalCallVal += v.callValueCr;
    totalPutVal += v.putValueCr;
  }

  // Filter active strikes near spot for ranking Supply/Demand & table display
  const activeEntries = allStrikes
    .map((k) => ({ strike: k, ...strikeMap.get(k)! }))
    .filter((r) => r.callOI > 0 || r.putOI > 0 || r.callVolume > 0 || r.putVolume > 0);

  // Supply zones = Highest Call OI (overhead Call writing resistance walls >= ~spot)
  const strictCalls = activeEntries.filter(
    (r) => (spotPrice <= 0 || r.strike >= spotPrice * 0.995) && (r.callOI > 0 || r.callVolume > 0)
  );
  const callPool =
    strictCalls.length > 0
      ? strictCalls
      : activeEntries.filter((r) => spotPrice <= 0 || r.strike >= spotPrice * 0.96);
  const callCandidates = [...callPool].sort(
    (a, b) => b.callOI + b.callVolume * 2 - (a.callOI + a.callVolume * 2)
  );

  // Demand zones = Highest Put OI (underlying Put writing support floors <= ~spot)
  const strictPuts = activeEntries.filter(
    (r) => (spotPrice <= 0 || r.strike <= spotPrice * 1.005) && (r.putOI > 0 || r.putVolume > 0)
  );
  const putPool =
    strictPuts.length > 0
      ? strictPuts
      : activeEntries.filter((r) => spotPrice <= 0 || r.strike <= spotPrice * 1.04);
  const putCandidates = [...putPool].sort(
    (a, b) => b.putOI + b.putVolume * 2 - (a.putOI + a.putVolume * 2)
  );

  const supplyZones: SupplyDemandZone[] = [];
  if (callCandidates[0]) {
    const c = callCandidates[0];
    supplyZones.push({
      kind: 'SUPPLY',
      rank: 'PRIMARY',
      strikePrice: c.strike,
      zoneLow: Number((c.strike - halfBand).toFixed(2)),
      zoneHigh: Number((c.strike + halfBand).toFixed(2)),
      driverSide: 'CE_WRITING_CALL_WALL',
      openInterest: c.callOI,
      oiChange: c.callOIChange,
      volumeContracts: c.callVolume,
      tradingValueCr: Number(c.callValueCr.toFixed(2)),
      label: `Primary Call Supply Wall @ ${c.strike} CE`,
    });
  }
  const secondSupply = callCandidates.find(
    (c) => supplyZones[0] && Math.abs(c.strike - supplyZones[0].strikePrice) >= step
  );
  if (secondSupply) {
    supplyZones.push({
      kind: 'SUPPLY',
      rank: 'SECONDARY',
      strikePrice: secondSupply.strike,
      zoneLow: Number((secondSupply.strike - halfBand).toFixed(2)),
      zoneHigh: Number((secondSupply.strike + halfBand).toFixed(2)),
      driverSide: 'CE_WRITING_CALL_WALL',
      openInterest: secondSupply.callOI,
      oiChange: secondSupply.callOIChange,
      volumeContracts: secondSupply.callVolume,
      tradingValueCr: Number(secondSupply.callValueCr.toFixed(2)),
      label: `Secondary Call Supply @ ${secondSupply.strike} CE`,
    });
  }

  const demandZones: SupplyDemandZone[] = [];
  if (putCandidates[0]) {
    const p = putCandidates[0];
    demandZones.push({
      kind: 'DEMAND',
      rank: 'PRIMARY',
      strikePrice: p.strike,
      zoneLow: Number((p.strike - halfBand).toFixed(2)),
      zoneHigh: Number((p.strike + halfBand).toFixed(2)),
      driverSide: 'PE_WRITING_PUT_WALL',
      openInterest: p.putOI,
      oiChange: p.putOIChange,
      volumeContracts: p.putVolume,
      tradingValueCr: Number(p.putValueCr.toFixed(2)),
      label: `Primary Put Demand Floor @ ${p.strike} PE`,
    });
  }
  const secondDemand = putCandidates.find(
    (p) => demandZones[0] && Math.abs(p.strike - demandZones[0].strikePrice) >= step
  );
  if (secondDemand) {
    demandZones.push({
      kind: 'DEMAND',
      rank: 'SECONDARY',
      strikePrice: secondDemand.strike,
      zoneLow: Number((secondDemand.strike - halfBand).toFixed(2)),
      zoneHigh: Number((secondDemand.strike + halfBand).toFixed(2)),
      driverSide: 'PE_WRITING_PUT_WALL',
      openInterest: secondDemand.putOI,
      oiChange: secondDemand.putOIChange,
      volumeContracts: secondDemand.putVolume,
      tradingValueCr: Number(secondDemand.putValueCr.toFixed(2)),
      label: `Secondary Put Demand @ ${secondDemand.strike} PE`,
    });
  }

  // Max Pain strike calculation over nearby strikes
  let atmStrike = allStrikes[0] ?? spotPrice;
  if (allStrikes.length > 0 && spotPrice > 0) {
    atmStrike = allStrikes.reduce((best, s) =>
      Math.abs(s - spotPrice) < Math.abs(best - spotPrice) ? s : best
    );
  }
  const nearbyForPain = activeEntries.slice(
    Math.max(0, activeEntries.findIndex((x) => x.strike === atmStrike) - 18),
    Math.min(activeEntries.length, activeEntries.findIndex((x) => x.strike === atmStrike) + 19)
  );
  let maxPainStrike = atmStrike;
  let minPayout = Infinity;
  for (const cand of nearbyForPain) {
    let payout = 0;
    for (const row of nearbyForPain) {
      if (cand.strike > row.strike) payout += (cand.strike - row.strike) * row.callOI;
      if (cand.strike < row.strike) payout += (row.strike - cand.strike) * row.putOI;
    }
    if (payout < minPayout) {
      minPayout = payout;
      maxPainStrike = cand.strike;
    }
  }

  const primarySupplyStrike = supplyZones[0]?.strikePrice;
  const secondarySupplyStrike = supplyZones[1]?.strikePrice;
  const primaryDemandStrike = demandZones[0]?.strikePrice;
  const secondaryDemandStrike = demandZones[1]?.strikePrice;

  // Keep +/- 18 strikes around ATM (plus any top zone strikes) for crisp table & chart speed
  const atmIdx = activeEntries.findIndex((x) => x.strike === atmStrike);
  const startIdx = atmIdx >= 0 ? Math.max(0, atmIdx - 15) : 0;
  const endIdx = atmIdx >= 0 ? Math.min(activeEntries.length, atmIdx + 16) : Math.min(35, activeEntries.length);
  const windowRows = activeEntries.slice(startIdx, endIdx);

  const strikes: StrikeFlowRow[] = windowRows.map((r) => {
    let zoneBias: StrikeFlowRow['zoneBias'] = 'NEUTRAL';
    if (r.strike === primarySupplyStrike) zoneBias = 'STRONG_SUPPLY';
    else if (r.strike === primaryDemandStrike) zoneBias = 'STRONG_DEMAND';
    else if (r.strike === secondarySupplyStrike || (r.callOI > r.putOI * 1.45 && r.strike > spotPrice)) {
      zoneBias = 'SUPPLY';
    } else if (r.strike === secondaryDemandStrike || (r.putOI > r.callOI * 1.45 && r.strike < spotPrice)) {
      zoneBias = 'DEMAND';
    } else if (r.strike === atmStrike || r.strike === maxPainStrike) {
      zoneBias = 'PIVOT';
    }

    return {
      strike: r.strike,
      callLtp: Number(r.callLtp.toFixed(2)),
      callVolume: r.callVolume,
      callValueCr: Number(r.callValueCr.toFixed(2)),
      callOI: r.callOI,
      callOIChange: r.callOIChange,
      putLtp: Number(r.putLtp.toFixed(2)),
      putVolume: r.putVolume,
      putValueCr: Number(r.putValueCr.toFixed(2)),
      putOI: r.putOI,
      putOIChange: r.putOIChange,
      totalCallPutValueCr: Number((r.callValueCr + r.putValueCr).toFixed(2)),
      zoneBias,
    };
  });

  return {
    strikes,
    supplyZones,
    demandZones,
    maxPainStrike,
    pcrByOI: totalCallOI > 0 ? Number((totalPutOI / totalCallOI).toFixed(2)) : 1,
    pcrByVolume: totalCallVol > 0 ? Number((totalPutVol / totalCallVol).toFixed(2)) : 1,
    totalCallValueCr: Number(totalCallVal.toFixed(2)),
    totalPutValueCr: Number(totalPutVal.toFixed(2)),
  };
}

function summarizeBhavSymbol(
  bhavSymbol: string,
  rows: BhavRow[],
  requestedExpiry?: string,
  stockCashDeals: StockInstitutionalDeal[] = []
): UnderlyingSupplyDemandDetail | null {
  if (!rows || rows.length === 0) return null;
  const isIndex = rows.some((r) => r.finInstrmTp === 'IDF' || r.finInstrmTp === 'IDO');
  const futuresRows = rows
    .filter((r) => r.finInstrmTp === 'IDF' || r.finInstrmTp === 'STF')
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  const optionRows = rows.filter((r) => r.finInstrmTp === 'IDO' || r.finInstrmTp === 'STO');

  const availableExpiries = Array.from(new Set(optionRows.map((r) => r.expiry).filter(Boolean))).sort();
  const activeExpiry =
    requestedExpiry && availableExpiries.includes(requestedExpiry)
      ? requestedExpiry
      : availableExpiries[0] || futuresRows[0]?.expiry || '';

  const scopedOptions = optionRows.filter((r) => !activeExpiry || r.expiry === activeExpiry);
  const spotPrice =
    futuresRows[0]?.underlyingPrice ||
    scopedOptions[0]?.underlyingPrice ||
    futuresRows[0]?.closePrice ||
    0;
  const lotSize = scopedOptions[0]?.lotSize || futuresRows[0]?.lotSize || 1;

  const strikeMap = new Map<
    number,
    {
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
    }
  >();

  for (const r of scopedOptions) {
    if (!r.strikePrice) continue;
    const cur = strikeMap.get(r.strikePrice) ?? {
      callLtp: 0,
      callVolume: 0,
      callValueCr: 0,
      callOI: 0,
      callOIChange: 0,
      putLtp: 0,
      putVolume: 0,
      putValueCr: 0,
      putOI: 0,
      putOIChange: 0,
    };
    if (r.optionType === 'CE') {
      cur.callLtp = r.closePrice;
      cur.callVolume += r.volumeContracts;
      cur.callValueCr += r.tradingValueCr;
      cur.callOI += r.openInterest;
      cur.callOIChange += r.oiChange;
    } else if (r.optionType === 'PE') {
      cur.putLtp = r.closePrice;
      cur.putVolume += r.volumeContracts;
      cur.putValueCr += r.tradingValueCr;
      cur.putOI += r.openInterest;
      cur.putOIChange += r.oiChange;
    }
    strikeMap.set(r.strikePrice, cur);
  }

  const computed = computeZonesAndStrikesFromOptionMap(strikeMap, spotPrice);

  const futures: DerivativeFuturesSummary[] = futuresRows.map((f) => ({
    symbol: BHAV_TO_DISPLAY[bhavSymbol] || bhavSymbol,
    expiry: f.expiry,
    contractName: f.contractName,
    underlyingPrice: f.underlyingPrice,
    closePrice: f.closePrice,
    settlementPrice: f.settlementPrice,
    highPrice: f.highPrice,
    lowPrice: f.lowPrice,
    openInterest: f.openInterest,
    oiChange: f.oiChange,
    volumeContracts: f.volumeContracts,
    tradingValueCr: f.tradingValueCr,
    lotSize: f.lotSize,
    buildup: classifyBuildup(f.closePrice - f.prevClose, f.oiChange),
  }));

  const totalFuturesValueCr = Number(
    futures.reduce((s, f) => s + f.tradingValueCr, 0).toFixed(2)
  );

  return {
    symbol: BHAV_TO_DISPLAY[bhavSymbol] || bhavSymbol,
    bhavSymbol,
    segment: isIndex ? 'INDEX' : 'STOCK',
    source: 'NSE F&O Official BhavCopy + Bulk/Block Deals',
    tradeDate: rows[0].tradeDate,
    spotPrice,
    lotSize,
    activeExpiry,
    availableExpiries,
    futures,
    pcrByOI: computed.pcrByOI,
    pcrByVolume: computed.pcrByVolume,
    maxPainStrike: computed.maxPainStrike,
    totalCallValueCr: computed.totalCallValueCr,
    totalPutValueCr: computed.totalPutValueCr,
    totalFuturesValueCr,
    supplyZones: computed.supplyZones,
    demandZones: computed.demandZones,
    strikes: computed.strikes,
    stockCashDeals,
  };
}

const GROWW_INDEX_CATALOG: Array<{
  symbol: string;
  bhavSymbol: string;
  slug: string;
  exchange: 'NSE' | 'BSE';
  defaultLot: number;
}> = [
  { symbol: 'NIFTY50', bhavSymbol: 'NIFTY', slug: 'nifty', exchange: 'NSE', defaultLot: 65 },
  { symbol: 'BANKNIFTY', bhavSymbol: 'BANKNIFTY', slug: 'nifty-bank', exchange: 'NSE', defaultLot: 30 },
  { symbol: 'FINNIFTY', bhavSymbol: 'FINNIFTY', slug: 'nifty-financial-services', exchange: 'NSE', defaultLot: 65 },
  { symbol: 'MIDCPNIFTY', bhavSymbol: 'MIDCPNIFTY', slug: 'nifty-midcap-select', exchange: 'NSE', defaultLot: 120 },
  { symbol: 'SENSEX', bhavSymbol: 'SENSEX', slug: 'sp-bse-sensex', exchange: 'BSE', defaultLot: 20 },
  { symbol: 'BANKEX', bhavSymbol: 'BANKEX', slug: 'sp-bse-bankex', exchange: 'BSE', defaultLot: 30 },
];

const GROWW_STOCK_CATALOG: Record<string, string> = {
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
  HAL: 'hindustan-aeronautics-ltd',
  BEL: 'bharat-electronics-ltd',
  BAJFINANCE: 'bajaj-finance-ltd',
  MARUTI: 'maruti-suzuki-india-ltd',
  SUNPHARMA: 'sun-pharmaceutical-industries-ltd',
  TITAN: 'titan-company-ltd',
  ADANIENT: 'adani-enterprises-ltd',
  TRENT: 'trent-ltd',
  TATASTEEL: 'tata-steel-ltd',
  WIPRO: 'wipro-ltd',
  HCLTECH: 'hcl-technologies-ltd',
  POWERGRID: 'power-grid-corporation-of-india-ltd',
};

const dynamicGrowwSlugCache = new Map<string, string | null>();

async function resolveGrowwSlugBySymbol(rawSym: string): Promise<string | null> {
  const sym = rawSym.trim().toUpperCase();
  const mappedSym = SYMBOL_TO_BHAV[sym] || sym;
  const idxMatch = GROWW_INDEX_CATALOG.find(
    (x) => x.symbol === sym || x.bhavSymbol === mappedSym
  );
  if (idxMatch) return idxMatch.slug;
  if (GROWW_STOCK_CATALOG[mappedSym]) return GROWW_STOCK_CATALOG[mappedSym];
  if (dynamicGrowwSlugCache.has(mappedSym)) {
    return dynamicGrowwSlugCache.get(mappedSym) ?? null;
  }

  try {
    const url = `https://groww.in/v1/api/search/v3/query/global/st_p_query?page=0&size=5&query=${encodeURIComponent(
      mappedSym
    )}&entity_type=Stocks&web=true`;
    const res = await fetch(url, {
      headers: WEB_HEADERS,
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as { data?: { content?: Array<Record<string, any>> } };
    const list = Array.isArray(json?.data?.content) ? json.data.content : [];
    const exact =
      list.find((c) => String(c?.nse_scrip_code || '').toUpperCase() === mappedSym) ?? list[0];
    const searchId = exact?.search_id ? String(exact.search_id) : null;
    dynamicGrowwSlugCache.set(mappedSym, searchId);
    return searchId;
  } catch {
    return null;
  }
}

async function fetchGrowwDerivativeDetail(
  symbol: string,
  slug: string,
  segment: 'INDEX' | 'STOCK',
  bhavSymbol: string,
  exchangeLabel: 'NSE' | 'BSE',
  requestedExpiry?: string,
  stockCashDeals: StockInstitutionalDeal[] = []
): Promise<UnderlyingSupplyDemandDetail | null> {
  const todayIst = getTodayIstYmd();
  const url = requestedExpiry
    ? `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
        slug
      )}?expiry=${encodeURIComponent(requestedExpiry)}`
    : `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
        slug
      )}`;
  try {
    const res = await fetch(url, {
      headers: WEB_HEADERS,
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    const oc = json?.optionChain;
    const chains = oc?.optionChains;
    if (!Array.isArray(chains) || chains.length === 0) return null;

    const spotPrice = Number(
      json?.livePrice?.value ?? json?.livePrice?.ltp ?? json?.futures?.[0]?.livePrice?.ltp ?? 0
    );
    const lotSize = Number(
      oc?.expiryDetailsDto?.expiryLotSize ??
        (symbol === 'SENSEX' ? 20 : symbol === 'BANKEX' ? 30 : 1)
    );
    const rawExpiries: string[] = Array.isArray(oc?.expiryDetailsDto?.expiryDates)
      ? oc.expiryDetailsDto.expiryDates
      : [];
    const availableExpiries = rawExpiries
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayIst)
      .sort();

    const currentExpRaw = String(oc?.expiryDetailsDto?.currentExpiry || '');
    const activeExpiry =
      requestedExpiry && availableExpiries.includes(requestedExpiry)
        ? requestedExpiry
        : currentExpRaw && currentExpRaw >= todayIst
        ? currentExpRaw
        : availableExpiries[0] || currentExpRaw;

    const strikeMap = new Map<
      number,
      {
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
      }
    >();

    for (const row of chains) {
      const rawStrike = Number(
        row?.strikePrice ?? row?.callOption?.strikePrice ?? row?.putOption?.strikePrice ?? 0
      );
      if (!rawStrike || rawStrike <= 0) continue;
      // Groww encodes strike prices in paise (* 100) across both indices and equities
      const strike = Number((rawStrike / 100).toFixed(2));
      if (!strike || strike <= 0) continue;

      const c = row?.callOption;
      const p = row?.putOption;
      const cLtp = Number(c?.ltp ?? c?.close ?? 0);
      const pLtp = Number(p?.ltp ?? p?.close ?? 0);
      const cVol = Number(c?.volume ?? 0);
      const pVol = Number(p?.volume ?? 0);
      const cOI = Number(c?.openInterest ?? 0);
      const pOI = Number(p?.openInterest ?? 0);
      const cPrevOI = Number(c?.prevOpenInterest ?? cOI);
      const pPrevOI = Number(p?.prevOpenInterest ?? pOI);

      strikeMap.set(strike, {
        callLtp: cLtp,
        callVolume: cVol,
        callValueCr: Number(((cVol * (strike + cLtp)) / 1e7).toFixed(2)),
        callOI: cOI,
        callOIChange: cOI - cPrevOI,
        putLtp: pLtp,
        putVolume: pVol,
        putValueCr: Number(((pVol * (strike + pLtp)) / 1e7).toFixed(2)),
        putOI: pOI,
        putOIChange: pOI - pPrevOI,
      });
    }

    const computed = computeZonesAndStrikesFromOptionMap(strikeMap, spotPrice);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const futures: DerivativeFuturesSummary[] = Array.isArray(json?.futures)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? json.futures.slice(0, 3).map((f: any) => {
          const lp = f?.livePrice || {};
          const futClose = Number(lp.ltp ?? lp.close ?? spotPrice);
          const futPrevClose = Number(lp.close ?? futClose);
          const futOI = Number(lp.openInterest ?? 0);
          const futPrevOI = Number(lp.prevOpenInterest ?? futOI);
          const futOIChg = futOI - futPrevOI;
          const futVol = Number(lp.volume ?? 0);
          return {
            symbol,
            expiry: String(f?.expiry || activeExpiry).trim(),
            contractName: String(f?.growwContractId || `${symbol} FUT`),
            underlyingPrice: spotPrice,
            closePrice: futClose,
            settlementPrice: futPrevClose,
            highPrice: Number(lp.high ?? futClose),
            lowPrice: Number(lp.low ?? futClose),
            openInterest: futOI,
            oiChange: futOIChg,
            volumeContracts: futVol,
            tradingValueCr: Number(((futVol * futClose) / 1e7).toFixed(2)),
            lotSize,
            buildup: classifyBuildup(futClose - futPrevClose, futOIChg),
          };
        })
      : [];

    const totalFuturesValueCr = Number(
      futures.reduce((s, f) => s + f.tradingValueCr, 0).toFixed(2)
    );

    return {
      symbol,
      bhavSymbol,
      segment,
      source: `${exchangeLabel} Live Derivatives Chain (Upcoming Expiries)`,
      tradeDate: todayIst,
      spotPrice,
      lotSize,
      activeExpiry,
      availableExpiries,
      futures,
      pcrByOI: computed.pcrByOI,
      pcrByVolume: computed.pcrByVolume,
      maxPainStrike: computed.maxPainStrike,
      totalCallValueCr: computed.totalCallValueCr,
      totalPutValueCr: computed.totalPutValueCr,
      totalFuturesValueCr,
      supplyZones: computed.supplyZones,
      demandZones: computed.demandZones,
      strikes: computed.strikes,
      stockCashDeals,
    };
  } catch {
    return null;
  }
}

const MCX_CATALOG: Array<{
  symbol: string;
  growwSlug: string;
  mcSym: string;
  name: string;
  strikeStep: number;
}> = [
  { symbol: 'GOLD', growwSlug: 'mcx_gold', mcSym: 'GOLD', name: 'MCX Gold Futures', strikeStep: 1000 },
  { symbol: 'SILVER', growwSlug: 'mcx_silver', mcSym: 'SILVER', name: 'MCX Silver Futures', strikeStep: 1000 },
  { symbol: 'CRUDEOIL', growwSlug: 'mcx_crudeoil', mcSym: 'CRUDEOIL', name: 'MCX Crude Oil Futures', strikeStep: 100 },
  { symbol: 'NATURALGAS', growwSlug: 'mcx_naturalgas', mcSym: 'NATURALGAS', name: 'MCX Natural Gas Futures', strikeStep: 10 },
  { symbol: 'COPPER', growwSlug: 'mcx_copper', mcSym: 'COPPER', name: 'MCX Copper Futures', strikeStep: 10 },
  { symbol: 'GOLDM', growwSlug: 'mcx_goldm', mcSym: 'GOLDM', name: 'MCX Gold Mini Futures', strikeStep: 1000 },
  { symbol: 'SILVERM', growwSlug: 'mcx_silverm', mcSym: 'SILVERM', name: 'MCX Silver Mini Futures', strikeStep: 1000 },
  { symbol: 'CRUDEOILM', growwSlug: 'mcx_crudeoilm', mcSym: 'CRUDEOILM', name: 'MCX Crude Oil Mini', strikeStep: 100 },
];

async function fetchMcxCommoditiesFlow(): Promise<CommodityMarketFlowItem[]> {
  const todayIst = getTodayIstYmd();
  const results = await Promise.all(
    MCX_CATALOG.map(async (item): Promise<CommodityMarketFlowItem | null> => {
      try {
        const html = await fetch(`https://groww.in/commodities/${item.growwSlug}`, {
          headers: WEB_HEADERS,
          signal: AbortSignal.timeout(4800),
        }).then((r) => (r.ok ? r.text() : ''));
        const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
        if (!nextMatch?.[1]) return null;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sd = (JSON.parse(nextMatch[1]) as any)?.props?.pageProps?.staticData;
        const live = sd?.livePriceDetails;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const allContracts: Array<{ contractId?: string; expiryDate?: string }> = Array.isArray(sd?.futureContracts)
          ? sd.futureContracts
          : [];
        const upcomingContracts = allContracts
          .filter((c) => c?.expiryDate && c.expiryDate >= todayIst)
          .sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate)));
        const frontContract = upcomingContracts[0] ?? allContracts[0];
        const expiry = String(frontContract?.expiryDate || '');
        const availableExpiries = upcomingContracts
          .map((c) => String(c.expiryDate || ''))
          .filter(Boolean);

        // Enrich with Moneycontrol MCX futures stats (avgPrice, tradedValLacs, oiBuildup)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let mcData: any = null;
        if (expiry) {
          try {
            const mcRes = await fetch(
              `https://priceapi.moneycontrol.com/pricefeed/mcx/commodityfutures/${item.mcSym}?expiry=${encodeURIComponent(
                expiry
              )}`,
              { headers: WEB_HEADERS, signal: AbortSignal.timeout(3500) }
            );
            if (mcRes.ok) {
              const mcJson = (await mcRes.json()) as { data?: Record<string, unknown> };
              mcData = mcJson?.data ?? null;
            }
          } catch {
            // optional enrichment
          }
        }

        const priceINR = Number(mcData?.lastPrice ?? live?.ltp ?? 0);
        if (!priceINR || priceINR <= 0) return null;
        const prevCloseINR = Number(mcData?.prevClose ?? live?.close ?? priceINR);
        const avgPriceINR = Number(mcData?.avgPrice ?? priceINR);
        const highPriceINR = Number(mcData?.highPrice ?? live?.high ?? priceINR);
        const lowPriceINR = Number(mcData?.lowPrice ?? live?.low ?? priceINR);
        const changePct =
          prevCloseINR > 0 ? Number((((priceINR - prevCloseINR) / prevCloseINR) * 100).toFixed(2)) : 0;

        const totalBuyQty = Number(live?.totalBuyQty ?? 0);
        const totalSellQty = Number(live?.totalSellQty ?? 0);
        const buySellRatio =
          totalSellQty > 0
            ? Number((totalBuyQty / totalSellQty).toFixed(2))
            : totalBuyQty > 0
            ? 2
            : 1;
        const volume = Number(mcData?.tradedVol ?? live?.volume ?? 0);
        const tradingValueLacs = Number(mcData?.tradedValLacs ?? 0);
        const tradingValueCr =
          tradingValueLacs > 0
            ? Number((tradingValueLacs / 100).toFixed(2))
            : Number(((volume * avgPriceINR) / 1e7).toFixed(2));
        const openInterest = Number(mcData?.openInt ?? live?.openInterest ?? 0);
        const oiChange = Number(mcData?.openIntChg ?? live?.oiDayChange ?? 0);
        const oiChangePct = Number(mcData?.openIntChgPerc ?? live?.oiDayChangePerc ?? 0);

        let buildup = classifyBuildup(priceINR - prevCloseINR, oiChange);
        const rawBuildup = String(mcData?.oiBuildup || '').toUpperCase();
        if (rawBuildup.includes('LONG BUILDUP')) buildup = 'LONG_BUILDUP';
        else if (rawBuildup.includes('SHORT BUILDUP')) buildup = 'SHORT_BUILDUP';
        else if (rawBuildup.includes('SHORT COVERING')) buildup = 'SHORT_COVERING';
        else if (rawBuildup.includes('LONG UNWINDING')) buildup = 'LONG_UNWINDING';

        const step = item.strikeStep;
        const atmStrike = Math.round(priceINR / step) * step;
        const demandAnchor = Math.floor(Math.min(lowPriceINR, avgPriceINR) / step) * step;
        const supplyAnchor = Math.ceil(Math.max(highPriceINR, avgPriceINR) / step) * step;

        const demandLow = Number(Math.min(lowPriceINR, demandAnchor).toFixed(2));
        const demandHigh = Number(Math.max(lowPriceINR * 1.003, Math.min(avgPriceINR, priceINR)).toFixed(2));
        const supplyLow = Number(Math.min(highPriceINR * 0.997, Math.max(avgPriceINR, priceINR)).toFixed(2));
        const supplyHigh = Number(Math.max(highPriceINR, supplyAnchor).toFixed(2));

        const strikeLevels: CommodityMarketFlowItem['strikeLevels'] = [-3, -2, -1, 0, 1, 2, 3].map((k) => {
          const strike = atmStrike + k * step;
          const distancePct = Number((((strike - priceINR) / priceINR) * 100).toFixed(2));
          let zoneRole: CommodityMarketFlowItem['strikeLevels'][number]['zoneRole'] = 'NEUTRAL';
          if (k === 2) zoneRole = 'PRIMARY_SUPPLY';
          else if (k === 1) zoneRole = 'SECONDARY_SUPPLY';
          else if (k === 0) zoneRole = 'ATM_PIVOT';
          else if (k === -1) zoneRole = 'SECONDARY_DEMAND';
          else if (k === -2) zoneRole = 'PRIMARY_DEMAND';
          return { strike, distancePct, zoneRole };
        });

        return {
          symbol: item.symbol,
          name: item.name,
          expiry,
          contractName: String(frontContract?.contractId || `MCX_${item.symbol}`),
          priceINR,
          avgPriceINR,
          prevCloseINR,
          highPriceINR,
          lowPriceINR,
          changePct,
          totalBuyQty,
          totalSellQty,
          buySellRatio,
          volume,
          tradingValueCr,
          openInterest,
          oiChange,
          oiChangePct: Number(oiChangePct.toFixed(2)),
          buildup,
          strikeStep: step,
          demandZone: { low: demandLow, high: demandHigh, anchorStrike: demandAnchor },
          supplyZone: { low: supplyLow, high: supplyHigh, anchorStrike: supplyAnchor },
          strikeLevels,
          availableExpiries,
          source: 'MCX Live Futures (Groww + Moneycontrol)',
        };
      } catch {
        return null;
      }
    })
  );

  return results.filter((c): c is CommodityMarketFlowItem => c !== null);
}

export async function getInstitutionalDeepSnapshot(
  forceRefresh = false
): Promise<InstitutionalDeepSnapshot> {
  if (!forceRefresh && cachedDeepSnapshot && Date.now() < cachedDeepSnapshot.expiresAt) {
    return cachedDeepSnapshot.data;
  }
  if (deepFetchInFlight) return deepFetchInFlight;

  deepFetchInFlight = (async () => {
    const todayIst = getTodayIstYmd();
    const [fiiDiiSnap, dealsBundle, bhavStore, commodities] = await Promise.all([
      getLiveFiiDiiData(forceRefresh),
      fetchNseBulkBlockDeals(forceRefresh),
      loadBhavCopyStore(forceRefresh),
      fetchMcxCommoditiesFlow(),
    ]);

    const participantSessions = await fetchParticipantSessions(fiiDiiSnap.records);

    const availableIndices: InstitutionalDeepSnapshot['availableIndices'] = [];
    const availableStocks: InstitutionalDeepSnapshot['availableStocks'] = [];

    if (bhavStore) {
      for (const [bhavSym, rows] of bhavStore.bySymbol.entries()) {
        const isIdx = rows.some((r) => r.finInstrmTp === 'IDF' || r.finInstrmTp === 'IDO');
        const detail = summarizeBhavSymbol(bhavSym, rows);
        if (!detail) continue;

        const frontFut = detail.futures[0];
        const totalTradedValueCr = Number(
          (detail.totalCallValueCr + detail.totalPutValueCr + detail.totalFuturesValueCr).toFixed(2)
        );
        if (isIdx) {
          availableIndices.push({
            symbol: detail.symbol,
            bhavSymbol: detail.bhavSymbol,
            spotPrice: detail.spotPrice,
            totalTradedValueCr,
            futuresOIChange: frontFut?.oiChange ?? 0,
            pcrOI: detail.pcrByOI,
            topSupplyStrike: detail.supplyZones[0]?.strikePrice ?? null,
            topDemandStrike: detail.demandZones[0]?.strikePrice ?? null,
          });
        } else {
          availableStocks.push({
            symbol: detail.symbol,
            spotPrice: detail.spotPrice,
            futuresClose: frontFut?.closePrice ?? detail.spotPrice,
            futuresOIChange: frontFut?.oiChange ?? 0,
            futuresBuildup: frontFut?.buildup ?? 'NEUTRAL',
            totalTradedValueCr,
            pcrOI: detail.pcrByOI,
            topSupplyStrike: detail.supplyZones[0]?.strikePrice ?? null,
            topDemandStrike: detail.demandZones[0]?.strikePrice ?? null,
          });
        }
      }
    }

    // Live Groww Option Chain + Futures across ALL 6 Indices & Top 24 F&O Stocks
    const existingIdxSyms = new Set(availableIndices.map((i) => i.symbol));
    const missingIndices = GROWW_INDEX_CATALOG.filter((idx) => !existingIdxSyms.has(idx.symbol));

    const existingStkSyms = new Set(availableStocks.map((s) => s.symbol));
    const stockEntries = Object.entries(GROWW_STOCK_CATALOG).filter(
      ([sym]) => !existingStkSyms.has(sym)
    );

    const [growwIndexDetails, growwStockDetails] = await Promise.all([
      Promise.all(
        missingIndices.map((idx) =>
          fetchGrowwDerivativeDetail(idx.symbol, idx.slug, 'INDEX', idx.bhavSymbol, idx.exchange)
        )
      ),
      Promise.all(
        stockEntries.map(([sym, slug]) =>
          fetchGrowwDerivativeDetail(sym, slug, 'STOCK', sym, 'NSE')
        )
      ),
    ]);

    for (const det of growwIndexDetails) {
      if (!det) continue;
      const frontFut = det.futures[0];
      availableIndices.push({
        symbol: det.symbol,
        bhavSymbol: det.bhavSymbol,
        spotPrice: det.spotPrice,
        totalTradedValueCr: Number(
          (det.totalCallValueCr + det.totalPutValueCr + det.totalFuturesValueCr).toFixed(2)
        ),
        futuresOIChange: frontFut?.oiChange ?? 0,
        pcrOI: det.pcrByOI,
        topSupplyStrike: det.supplyZones[0]?.strikePrice ?? null,
        topDemandStrike: det.demandZones[0]?.strikePrice ?? null,
      });
    }

    for (const det of growwStockDetails) {
      if (!det) continue;
      const frontFut = det.futures[0];
      availableStocks.push({
        symbol: det.symbol,
        spotPrice: det.spotPrice,
        futuresClose: frontFut?.closePrice ?? det.spotPrice,
        futuresOIChange: frontFut?.oiChange ?? 0,
        futuresBuildup: frontFut?.buildup ?? 'NEUTRAL',
        totalTradedValueCr: Number(
          (det.totalCallValueCr + det.totalPutValueCr + det.totalFuturesValueCr).toFixed(2)
        ),
        pcrOI: det.pcrByOI,
        topSupplyStrike: det.supplyZones[0]?.strikePrice ?? null,
        topDemandStrike: det.demandZones[0]?.strikePrice ?? null,
      });
    }

    availableIndices.sort((a, b) => b.totalTradedValueCr - a.totalTradedValueCr);
    availableStocks.sort((a, b) => b.totalTradedValueCr - a.totalTradedValueCr);

    const sources: string[] = [];
    if (participantSessions.length > 0) {
      sources.push(
        bhavStore
          ? 'NSE Clearing Participant OI & Volume'
          : 'NiftyTrader + Moneycontrol FII/DII F&O Matrix'
      );
    }
    if (dealsBundle.deals.length > 0) sources.push('NSE/BSE Institutional Bulk & Block Deals');
    if (bhavStore) sources.push('NSE F&O Official BhavCopy');
    else if (availableIndices.length > 0 || availableStocks.length > 0) {
      sources.push('NSE & BSE Live Option Chain + Futures');
    }
    if (commodities.length > 0) sources.push('MCX Live Commodities Futures');

    const snapshot: InstitutionalDeepSnapshot = {
      fetchedAt: new Date().toISOString(),
      tradeDate:
        availableIndices.length > 0 || commodities.length > 0
          ? todayIst
          : participantSessions[0]?.date ?? bhavStore?.tradeDate ?? fiiDiiSnap.latestDate,
      sources,
      participantSessions,
      bulkBlockDeals: dealsBundle.deals,
      stockDealZones: dealsBundle.zones,
      bhavCopyTradeDate:
        bhavStore?.tradeDate ?? participantSessions[0]?.date ?? fiiDiiSnap.latestDate ?? null,
      availableIndices,
      availableStocks,
      commodities,
    };

    cachedDeepSnapshot = { data: snapshot, expiresAt: Date.now() + DEEP_CACHE_TTL_MS };
    return snapshot;
  })().finally(() => {
    deepFetchInFlight = null;
  });

  return deepFetchInFlight;
}

export async function getUnderlyingSupplyDemandDetail(
  rawSymbol: string,
  requestedExpiry?: string,
  forceRefresh = false
): Promise<UnderlyingSupplyDemandDetail | null> {
  const upper = rawSymbol.trim().toUpperCase();
  const bhavSymbol = SYMBOL_TO_BHAV[upper] || upper;

  const [bhavStore, dealsBundle] = await Promise.all([
    loadBhavCopyStore(forceRefresh),
    fetchNseBulkBlockDeals(forceRefresh),
  ]);
  const matchingDeals = dealsBundle.deals.filter((d) => d.symbol === bhavSymbol);

  if (bhavStore) {
    const rows = bhavStore.bySymbol.get(bhavSymbol);
    if (rows && rows.length > 0) {
      return summarizeBhavSymbol(bhavSymbol, rows, requestedExpiry, matchingDeals);
    }
  }

  // Try live NSE/BSE Option Chain + Futures via Groww (all 6 indices + any NSE F&O stock)
  const idxEntry = GROWW_INDEX_CATALOG.find(
    (x) => x.symbol === upper || x.bhavSymbol === bhavSymbol
  );
  if (idxEntry) {
    const detail = await fetchGrowwDerivativeDetail(
      idxEntry.symbol,
      idxEntry.slug,
      'INDEX',
      idxEntry.bhavSymbol,
      idxEntry.exchange,
      requestedExpiry,
      matchingDeals
    );
    if (detail) return detail;
  }

  const slug = await resolveGrowwSlugBySymbol(upper);
  if (slug) {
    const detail = await fetchGrowwDerivativeDetail(
      bhavSymbol,
      slug,
      'STOCK',
      bhavSymbol,
      'NSE',
      requestedExpiry,
      matchingDeals
    );
    if (detail) return detail;
  }

  // Fallback for Cash-only stock that has Bulk/Block deals even without F&O contracts
  if (matchingDeals.length > 0) {
    const buyDeals = matchingDeals.filter((d) => d.side === 'BUY');
    const sellDeals = matchingDeals.filter((d) => d.side === 'SELL');
    const buyQty = buyDeals.reduce((s, d) => s + d.quantity, 0);
    const sellQty = sellDeals.reduce((s, d) => s + d.quantity, 0);
    const buyVal = buyDeals.reduce((s, d) => s + d.quantity * d.priceINR, 0);
    const sellVal = sellDeals.reduce((s, d) => s + d.quantity * d.priceINR, 0);
    const demandAvg = buyQty > 0 ? Number((buyVal / buyQty).toFixed(2)) : null;
    const supplyAvg = sellQty > 0 ? Number((sellVal / sellQty).toFixed(2)) : null;
    const spotPrice = demandAvg ?? supplyAvg ?? matchingDeals[0].priceINR;

    return {
      symbol: bhavSymbol,
      bhavSymbol,
      segment: 'STOCK',
      source: 'NSE Cash Bulk & Block Deals',
      tradeDate: matchingDeals[0].date,
      spotPrice,
      lotSize: 1,
      activeExpiry: '',
      availableExpiries: [],
      futures: [],
      pcrByOI: 1,
      pcrByVolume: 1,
      maxPainStrike: spotPrice,
      totalCallValueCr: 0,
      totalPutValueCr: 0,
      totalFuturesValueCr: 0,
      supplyZones: supplyAvg
        ? [
            {
              kind: 'SUPPLY',
              rank: 'PRIMARY',
              strikePrice: supplyAvg,
              zoneLow: Number((supplyAvg * 0.995).toFixed(2)),
              zoneHigh: Number((supplyAvg * 1.005).toFixed(2)),
              driverSide: 'CASH_BLOCK_DEAL',
              openInterest: 0,
              oiChange: 0,
              volumeContracts: sellQty,
              tradingValueCr: Number((sellVal / 1e7).toFixed(2)),
              label: `Institutional Cash Sell VWAP @ ₹${supplyAvg}`,
            },
          ]
        : [],
      demandZones: demandAvg
        ? [
            {
              kind: 'DEMAND',
              rank: 'PRIMARY',
              strikePrice: demandAvg,
              zoneLow: Number((demandAvg * 0.995).toFixed(2)),
              zoneHigh: Number((demandAvg * 1.005).toFixed(2)),
              driverSide: 'CASH_BLOCK_DEAL',
              openInterest: 0,
              oiChange: 0,
              volumeContracts: buyQty,
              tradingValueCr: Number((buyVal / 1e7).toFixed(2)),
              label: `Institutional Cash Buy VWAP @ ₹${demandAvg}`,
            },
          ]
        : [],
      strikes: [],
      stockCashDeals: matchingDeals,
      note: 'Cash-market only stock (not part of NSE F&O segment). Zones derived from institutional Bulk/Block trade VWAP.',
    };
  }

  return null;
}
