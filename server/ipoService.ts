import type {
  IpoCategoryBid,
  IpoDetailData,
  IpoFinancialSeries,
  IpoPhase,
  IpoSubscriptionTier,
  IpoSummaryItem,
  IpoWebFeedSnapshot,
} from '../src/shared/types';
import { enrichIpoDetailFromWeb } from './ipoDetailEnricher';

const WEB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json,text/html,application/xhtml+xml,*/*;q=0.9',
};

const GROWW_IPO_LIST_URL = 'https://groww.in/ipo';
const CACHE_TTL_FEED_MS = 120_000;
const CACHE_TTL_DETAIL_MS = 300_000;
const CACHE_TTL_ARCHIVE_MS = 6 * 60 * 60 * 1000;
const IPO_ARCHIVE_START_YEAR = 2021;

interface ChittorgarhRow {
  Company?: string;
  'Issue Category'?: string;
  'Pricing Method'?: string;
  'Opening Date'?: string;
  'Closing Date'?: string;
  'Listing Date'?: string;
  'Issue Price (Rs.)'?: string;
  'Total Issue Amount (Incl.Firm reservations) (Rs.cr.)'?: string;
  'Fresh Capital (Rs.cr.)'?: string;
  'Fresh Capital as % of Issue Amount'?: string;
  'Offer for sale (Rs.cr.)'?: string;
  'Offer for sale as % of Issue Amount'?: string;
  'Issue Amount (Rs.cr.)'?: string;
  'Listing at'?: string;
  'Left Lead Manager'?: string;
  '~isin'?: string;
  '~bse_script_code'?: string;
  '~nse_symbol'?: string;
  '~URLRewrite_Folder_Name'?: string;
  '~IPO'?: string;
  '~Issue_Open_Date'?: string;
  '~IssueCloseDate'?: string;
  '~ListingDate'?: string;
}

interface ChittorgarhParsed {
  companyName: string;
  url: string | null;
  boardType: 'MAINBOARD' | 'SME';
  pricingMethod: string | null;
  openDate: string | null;
  closeDate: string | null;
  listingDate: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  issueSizeCr: number | null;
  freshCapitalCr: number | null;
  freshCapitalPct: number | null;
  ofsCr: number | null;
  ofsPct: number | null;
  exchanges: string[];
  leadManager: string | null;
  isin: string | null;
  bseScripCode: string | null;
  nseScripCode: string | null;
}

interface GmpParsed {
  companyName: string;
  gmpINR: number | null;
  gmpPct: number | null;
  gmpLowINR: number | null;
  gmpHighINR: number | null;
  gmpTrend: 'UP' | 'DOWN' | 'FLAT' | null;
  gmpRating: number | null;
  gmpUpdatedAt: string | null;
  gmpSource: string;
  priceRef: number | null;
  lotSizeRef: number | null;
  subRef: number | null;
  investorgainUrl?: string | null;
}

interface HistoricalTrackerEntry {
  id: string;
  companyName: string;
  boardType: 'MAINBOARD' | 'SME';
  nseScripCode: string | null;
  bseScripCode: string | null;
  listingDate: string | null;
  listingYear: number;
  issueSizeCr: number | null;
  overallSubscription: number | null;
  issuePrice: number | null;
  gmpINR: number | null;
  gmpPct: number | null;
  estListingPriceINR: number | null;
  listingPrice: number | null;
  listingReturnPct: number | null;
  listingDayCloseINR: number | null;
  gmpRating: number | null;
  gmpUpdatedAt: string | null;
  gmpSource: string | null;
  investorgainUrl: string | null;
  ipocentralUrl: string | null;
}

let cachedFeed: { snapshot: IpoWebFeedSnapshot; expiresAt: number } | null = null;
let cachedChittorgarh: { rows: ChittorgarhParsed[]; expiresAt: number } | null = null;
let cachedGmp: { rows: GmpParsed[]; sources: string[]; expiresAt: number } | null = null;
let cachedPastArchive: { rows: HistoricalTrackerEntry[]; expiresAt: number } | null = null;
let cachedCurrentYearArchive: { year: number; rows: HistoricalTrackerEntry[]; expiresAt: number } | null = null;
const detailCache = new Map<string, { data: IpoDetailData; expiresAt: number }>();

function decodeHtmlEntities(input?: string | null): string {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function stripHtmlTags(input?: string | null): string {
  if (!input) return '';
  return decodeHtmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHref(input?: string | null): string | null {
  if (!input) return null;
  const m = input.match(/href=["']([^"']+)["']/i);
  return m?.[1] ?? null;
}

function normalizeNameKey(name?: string | null): string {
  if (!name) return '';
  return stripHtmlTags(name)
    .toLowerCase()
    .replace(/\b(limited|ltd|india|holdings|private|pvt|ipo|sme)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseFiniteNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = typeof val === 'string' ? val.replace(/,/g, '').trim() : val;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseAccountingOrFloat(raw?: string | null): number | null {
  if (!raw) return null;
  const s = stripHtmlTags(raw).replace(/,/g, '').replace(/%/g, '').trim();
  if (!s || s === '-' || s === '--' || s === 'N/A' || s === 'NA') return null;
  const paren = s.match(/^\(([-+]?\d+(?:\.\d+)?)\)$/);
  if (paren) {
    const n = Number(paren[1]);
    return Number.isFinite(n) ? -Math.abs(n) : null;
  }
  const m = s.match(/[-+]?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function parsePriceBandStr(raw?: string | null): { min: number | null; max: number | null } {
  if (!raw) return { min: null, max: null };
  const matches = raw.replace(/,/g, '').match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return { min: null, max: null };
  const nums = matches.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return { min: null, max: null };
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

function formatDateYmdFromEpoch(ms?: number | null): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  try {
    return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  } catch {
    return null;
  }
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function normalizeChittorgarhDate(raw?: string | null, fallbackYear?: number): string | null {
  if (!raw) return null;
  const s = stripHtmlTags(raw).trim();
  if (!s || s === '-' || s === 'TBA') return null;

  // Handle ISO prefix like 2026-12-01 or 2026-12-01T00:00:00
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  // Handle MM/DD/YYYY or MM-DD-YYYY (e.g., 12/30/2019, 11-27-2026)
  const mdy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (mdy) {
    const a = Number(mdy[1]);
    const b = Number(mdy[2]);
    const yyyy = mdy[3];
    // Usually MM/DD/YYYY in IPOCentral tables unless first > 12 (then DD/MM/YYYY)
    const mm = a > 12 ? b : a;
    const dd = a > 12 ? a : b;
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }

  // Handle DD-MMM-YYYY or DD MMM YYYY (e.g., 01-Dec-2026, 30 Dec 2025, 16 March 2020)
  const dmyFull = s.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{2,4})$/);
  if (dmyFull) {
    const mm = MONTH_MAP[dmyFull[2].toLowerCase()];
    if (mm) {
      const yrRaw = dmyFull[3];
      const yyyy = yrRaw.length === 2 ? `20${yrRaw}` : yrRaw;
      return `${yyyy}-${mm}-${dmyFull[1].padStart(2, '0')}`;
    }
  }

  // Handle DD MMM with fallback year (e.g., "16 Jan" on yearly archive tables)
  if (fallbackYear) {
    const dmOnly = s.match(/^(\d{1,2})[\s-]+([A-Za-z]+)$/);
    if (dmOnly) {
      const mm = MONTH_MAP[dmOnly[2].toLowerCase()];
      if (mm) return `${fallbackYear}-${mm}-${dmOnly[1].padStart(2, '0')}`;
    }
  }

  return s;
}

function extractYearFromDate(ymd?: string | null): number | null {
  if (!ymd) return null;
  const m = ymd.match(/^(\d{4})-/);
  return m ? Number(m[1]) : null;
}

function parseExchangesList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,/&]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getCurrentIndianFyParams(): { month: number; year: number; fy: string } {
  const now = new Date();
  const parts = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-');
  const year = Number(parts[0]) || now.getUTCFullYear();
  const month = Number(parts[1]) || now.getUTCMonth() + 1;
  const fyStart = month >= 4 ? year : year - 1;
  const fyEndShort = String(fyStart + 1).slice(-2);
  return { month, year, fy: `${fyStart}-${fyEndShort}` };
}

async function fetchChittorgarhAll(forceRefresh = false): Promise<ChittorgarhParsed[]> {
  if (!forceRefresh && cachedChittorgarh && Date.now() < cachedChittorgarh.expiresAt) {
    return cachedChittorgarh.rows;
  }
  const { month, year, fy } = getCurrentIndianFyParams();
  const url = `https://webnodejs.chittorgarh.com/cloud/report/data-read/82/1/${month}/${year}/${fy}/0/all/0`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, {
      headers: { ...WEB_HEADERS, Referer: 'https://www.chittorgarh.com/' },
      signal: controller.signal,
    });
    if (!res.ok) return cachedChittorgarh?.rows ?? [];
    const json = (await res.json()) as { reportTableData?: ChittorgarhRow[] };
    const rawRows = Array.isArray(json?.reportTableData) ? json.reportTableData : [];
    const parsed: ChittorgarhParsed[] = rawRows
      .map((r) => {
        const companyName = stripHtmlTags(r.Company);
        if (!companyName) return null;
        const priceBand = parsePriceBandStr(r['Issue Price (Rs.)']);
        const totalAmt =
          parseFiniteNum(r['Issue Amount (Rs.cr.)']) ??
          parseFiniteNum(r['Total Issue Amount (Incl.Firm reservations) (Rs.cr.)']);
        const freshCr = parseFiniteNum(r['Fresh Capital (Rs.cr.)']);
        const ofsCr = parseFiniteNum(r['Offer for sale (Rs.cr.)']);
        return {
          companyName,
          url: extractHref(r.Company),
          boardType: (r['Issue Category'] || '').toUpperCase().includes('SME') ? 'SME' : 'MAINBOARD',
          pricingMethod: r['Pricing Method']?.trim() || null,
          openDate: normalizeChittorgarhDate(r['Opening Date'] || r['~Issue_Open_Date']),
          closeDate: normalizeChittorgarhDate(r['Closing Date'] || r['~IssueCloseDate']),
          listingDate: normalizeChittorgarhDate(r['Listing Date'] || r['~ListingDate']),
          minPrice: priceBand.min,
          maxPrice: priceBand.max,
          issueSizeCr: totalAmt && totalAmt > 0 ? totalAmt : freshCr,
          freshCapitalCr: freshCr && freshCr > 0 ? freshCr : null,
          freshCapitalPct: parseFiniteNum(r['Fresh Capital as % of Issue Amount']),
          ofsCr: ofsCr && ofsCr > 0 ? ofsCr : null,
          ofsPct: parseFiniteNum(r['Offer for sale as % of Issue Amount']),
          exchanges: parseExchangesList(r['Listing at']),
          leadManager: stripHtmlTags(r['Left Lead Manager']) || null,
          isin: r['~isin']?.trim() || null,
          bseScripCode: r['~bse_script_code']?.trim() || null,
          nseScripCode: r['~nse_symbol']?.trim() || null,
        } satisfies ChittorgarhParsed;
      })
      .filter((x): x is ChittorgarhParsed => x !== null);

    cachedChittorgarh = { rows: parsed, expiresAt: Date.now() + CACHE_TTL_FEED_MS };
    return parsed;
  } catch {
    return cachedChittorgarh?.rows ?? [];
  } finally {
    clearTimeout(timeout);
  }
}

function buildChittorgarhLookup(rows: ChittorgarhParsed[]) {
  const byIsin = new Map<string, ChittorgarhParsed>();
  const byNse = new Map<string, ChittorgarhParsed>();
  const byName = new Map<string, ChittorgarhParsed>();
  for (const row of rows) {
    if (row.isin) byIsin.set(row.isin.toUpperCase(), row);
    if (row.nseScripCode) byNse.set(row.nseScripCode.toUpperCase(), row);
    const key = normalizeNameKey(row.companyName);
    if (key && !byName.has(key)) byName.set(key, row);
  }
  return (item: { isin?: string | null; symbol?: string | null; companyName?: string | null }) => {
    if (item.isin && byIsin.has(item.isin.toUpperCase())) return byIsin.get(item.isin.toUpperCase())!;
    if (item.symbol && byNse.has(item.symbol.toUpperCase())) return byNse.get(item.symbol.toUpperCase())!;
    const key = normalizeNameKey(item.companyName);
    if (key && byName.has(key)) return byName.get(key)!;
    return undefined;
  };
}

function cleanGmpCompanyTitle(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[email\s*protected\]/gi, ' ')
    .replace(/\b(?:L|O|U|C|Allotted)\b\s*$/g, ' ')
    .replace(/\b(?:IPO|BSE SME|NSE SME|SME IPO|Mainboard)\b[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchInvestorGainGmp(): Promise<GmpParsed[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch('https://www.investorgain.com/report/live-ipo-gmp/331/all', {
      headers: WEB_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const html = await res.text();
    const trs = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const out: GmpParsed[] = [];

    for (const tr of trs) {
      const rawTds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
      if (rawTds.length < 7) continue;

      const nameText = cleanGmpCompanyTitle(rawTds[0]);
      if (!nameText || nameText.toLowerCase() === 'name') continue;

      const gmpCell = decodeHtmlEntities(rawTds[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const ratingCell = decodeHtmlEntities(rawTds[2]);
      const subCell = decodeHtmlEntities(rawTds[3]).replace(/<[^>]+>/g, ' ').trim();
      const priceCell = decodeHtmlEntities(rawTds[4]).replace(/<[^>]+>/g, ' ').trim();
      const lotCell = decodeHtmlEntities(rawTds[6]).replace(/<[^>]+>/g, ' ').trim();
      const updatedCell = rawTds[11]
        ? decodeHtmlEntities(rawTds[11]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        : null;

      let gmpINR: number | null = null;
      const gmpMatch = gmpCell.match(/₹\s*([-+]?\d+(?:\.\d+)?)/);
      if (gmpMatch) {
        const val = Number(gmpMatch[1]);
        if (Number.isFinite(val)) gmpINR = val;
      }

      let gmpPct: number | null = null;
      const pctMatch = gmpCell.match(/\(\s*([-+]?\d+(?:\.\d+)?)%\s*\)/);
      if (pctMatch) {
        const val = Number(pctMatch[1]);
        if (Number.isFinite(val)) gmpPct = val;
      }

      let gmpLowINR: number | null = null;
      let gmpHighINR: number | null = null;
      const hlMatch = gmpCell.match(/([-+]?\d+(?:\.\d+)?)\s*↓\s*\/\s*([-+]?\d+(?:\.\d+)?)\s*↑/);
      if (hlMatch) {
        const lo = Number(hlMatch[1]);
        const hi = Number(hlMatch[2]);
        if (Number.isFinite(lo) && Number.isFinite(hi) && (lo !== 0 || hi !== 0)) {
          gmpLowINR = lo;
          gmpHighINR = hi;
        }
      }

      const fireMatches = ratingCell.match(/🔥/g);
      const gmpRating = fireMatches && fireMatches.length > 0 ? Math.min(5, fireMatches.length) : null;

      const subMatch = subCell.match(/(\d+(?:\.\d+)?)x/i);
      const subRef = subMatch ? Number(subMatch[1]) : null;
      const priceRef = parseFiniteNum(priceCell.replace(/[^0-9.]/g, ''));
      const lotSizeRef = parseFiniteNum(lotCell.replace(/,/g, ''));

      let gmpTrend: GmpParsed['gmpTrend'] = null;
      if (gmpINR !== null && gmpLowINR !== null && gmpHighINR !== null) {
        if (gmpINR >= gmpHighINR && gmpINR > 0) gmpTrend = 'UP';
        else if (gmpINR <= gmpLowINR && gmpHighINR > gmpLowINR) gmpTrend = 'DOWN';
        else gmpTrend = 'FLAT';
      } else if (gmpINR === 0) {
        gmpTrend = 'FLAT';
      }

      const rawHref = extractHref(rawTds[0]);
      const igUrl = rawHref
        ? rawHref.startsWith('http')
          ? rawHref
          : `https://www.investorgain.com${rawHref}`
        : null;

      out.push({
        companyName: nameText,
        gmpINR,
        gmpPct,
        gmpLowINR,
        gmpHighINR,
        gmpTrend,
        gmpRating,
        gmpUpdatedAt: updatedCell && updatedCell !== '-' ? updatedCell : null,
        gmpSource: 'InvestorGain',
        priceRef,
        lotSizeRef,
        subRef,
        investorgainUrl: igUrl,
      });
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchIpoWatchGmp(): Promise<GmpParsed[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch('https://ipowatch.in/ipo-grey-market-premium-latest-ipo-gmp/', {
      headers: WEB_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const html = await res.text();
    const trs = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const out: GmpParsed[] = [];

    for (const tr of trs) {
      const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
        decodeHtmlEntities(m[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      );
      if (tds.length < 4) continue;

      const nameText = cleanGmpCompanyTitle(tds[0]);
      if (!nameText || nameText.toLowerCase().includes('ipo name')) continue;

      // Table 1 (Live / Upcoming): [Name, GMP (+₹ 7), Trend (↑/↓/→), Price Band, Date, Type, Status, Updated]
      // Table 2 (Recent Listed): [Name, Listing Date, Issue Price, Listing Price, Gain ₹, Gain %]
      const isTable1 =
        tds.length >= 6 &&
        (tds[1].includes('₹') || tds[2] === '↑' || tds[2] === '↓' || tds[2] === '→');

      if (isTable1) {
        const gmpNumMatch = tds[1].replace(/\s+/g, '').match(/([-+]?)₹?(\d+(?:\.\d+)?)/);
        let gmpINR: number | null = null;
        if (gmpNumMatch) {
          const sign = gmpNumMatch[1] === '-' ? -1 : 1;
          const mag = Number(gmpNumMatch[2]);
          if (Number.isFinite(mag)) gmpINR = sign * mag;
        }
        const gmpTrend: GmpParsed['gmpTrend'] = tds[2].includes('↑')
          ? 'UP'
          : tds[2].includes('↓')
          ? 'DOWN'
          : tds[2].includes('→')
          ? 'FLAT'
          : null;
        const pb = parsePriceBandStr(tds[3]);
        const priceRef = pb.max ?? pb.min;
        const gmpPct =
          gmpINR !== null && priceRef && priceRef > 0
            ? Number(((gmpINR / priceRef) * 100).toFixed(2))
            : null;
        const updatedAt = tds[7] || null;

        out.push({
          companyName: nameText,
          gmpINR,
          gmpPct,
          gmpLowINR: null,
          gmpHighINR: null,
          gmpTrend,
          gmpRating: null,
          gmpUpdatedAt: updatedAt,
          gmpSource: 'IPOWatch',
          priceRef,
          lotSizeRef: null,
          subRef: null,
        });
      }
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLiveGmpAll(
  forceRefresh = false
): Promise<{ rows: GmpParsed[]; sources: string[] }> {
  if (!forceRefresh && cachedGmp && Date.now() < cachedGmp.expiresAt) {
    return { rows: cachedGmp.rows, sources: cachedGmp.sources };
  }

  const [igRows, iwRows] = await Promise.all([fetchInvestorGainGmp(), fetchIpoWatchGmp()]);
  const merged = new Map<string, GmpParsed>();

  for (const r of igRows) {
    const key = normalizeNameKey(r.companyName);
    if (!key) continue;
    merged.set(key, r);
  }

  for (const r of iwRows) {
    const key = normalizeNameKey(r.companyName);
    if (!key) continue;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, r);
    } else {
      merged.set(key, {
        ...existing,
        gmpINR: existing.gmpINR ?? r.gmpINR,
        gmpPct: existing.gmpPct ?? r.gmpPct,
        gmpTrend: r.gmpTrend ?? existing.gmpTrend,
        gmpUpdatedAt: existing.gmpUpdatedAt || r.gmpUpdatedAt,
        gmpSource: existing.gmpSource.includes('IPOWatch')
          ? existing.gmpSource
          : `${existing.gmpSource} + IPOWatch`,
        priceRef: existing.priceRef ?? r.priceRef,
        investorgainUrl: existing.investorgainUrl ?? r.investorgainUrl ?? null,
      });
    }
  }

  const sources: string[] = [];
  if (igRows.length > 0) sources.push('InvestorGain Live GMP');
  if (iwRows.length > 0) sources.push('IPOWatch Live GMP');

  const rows = Array.from(merged.values());
  if (rows.length > 0) {
    cachedGmp = { rows, sources, expiresAt: Date.now() + CACHE_TTL_FEED_MS };
  }
  return { rows, sources };
}

function buildGmpLookup(rows: GmpParsed[]) {
  const byKey = new Map<string, GmpParsed>();
  for (const r of rows) {
    const k = normalizeNameKey(r.companyName);
    if (k && !byKey.has(k)) byKey.set(k, r);
  }
  return (companyName?: string | null): GmpParsed | undefined => {
    const key = normalizeNameKey(companyName);
    if (!key) return undefined;
    const exact = byKey.get(key);
    if (exact) return exact;
    for (const [k, row] of byKey.entries()) {
      if (k.length >= 6 && key.length >= 6 && (k.startsWith(key) || key.startsWith(k))) {
        return row;
      }
    }
    return undefined;
  };
}

function computeGmpMetrics(
  gmp: GmpParsed | undefined,
  refPrice: number | null,
  lotSize: number | null
) {
  if (!gmp) {
    return {
      gmpINR: null,
      gmpPct: null,
      estListingPriceINR: null,
      estLotGainINR: null,
      gmpLowINR: null,
      gmpHighINR: null,
      gmpTrend: null,
      gmpRating: null,
      gmpUpdatedAt: null,
      gmpSource: null,
    };
  }
  const effectivePrice = refPrice && refPrice > 0 ? refPrice : gmp.priceRef;
  const gmpINR = gmp.gmpINR;
  const gmpPct =
    gmp.gmpPct !== null
      ? gmp.gmpPct
      : gmpINR !== null && effectivePrice && effectivePrice > 0
      ? Number(((gmpINR / effectivePrice) * 100).toFixed(2))
      : null;
  const estListingPriceINR =
    gmpINR !== null && effectivePrice && effectivePrice > 0
      ? Number((effectivePrice + gmpINR).toFixed(2))
      : null;
  const effectiveLot = lotSize && lotSize > 0 ? lotSize : gmp.lotSizeRef;
  const estLotGainINR =
    gmpINR !== null && effectiveLot && effectiveLot > 0
      ? Math.round(gmpINR * effectiveLot)
      : null;

  return {
    gmpINR,
    gmpPct,
    estListingPriceINR,
    estLotGainINR,
    gmpLowINR: gmp.gmpLowINR,
    gmpHighINR: gmp.gmpHighINR,
    gmpTrend: gmp.gmpTrend,
    gmpRating: gmp.gmpRating,
    gmpUpdatedAt: gmp.gmpUpdatedAt,
    gmpSource: gmp.gmpSource,
  };
}

function parseInvestorGainSymbol(raw?: string | null): {
  nse: string | null;
  bse: string | null;
} {
  if (!raw) return { nse: null, bse: null };
  const parts = stripHtmlTags(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let nse: string | null = null;
  let bse: string | null = null;
  for (const part of parts) {
    if (/^\d{5,7}$/.test(part)) bse = part;
    else if (/^[A-Z0-9&-]{2,}$/i.test(part)) nse = part.toUpperCase();
  }
  return { nse, bse };
}

function parseRupeeNumber(raw?: string | null): number | null {
  if (!raw) return null;
  const text = stripHtmlTags(raw).replace(/,/g, '');
  if (!text || text === '₹-' || text === '₹--' || text === '-') return null;
  const m = text.match(/₹\s*([-+]?\d+(?:\.\d+)?)/);
  if (m) {
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  }
  return parseAccountingOrFloat(text);
}

async function fetchInvestorGainTrackerByYear(
  year: number
): Promise<HistoricalTrackerEntry[]> {
  const fy = `${year}-${String(year + 1).slice(-2)}`;
  const url = `https://webnodejs.investorgain.com/cloud/v2/report/data-read/377/1/11/${year}/${fy}/0/all?search=`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, {
      headers: { ...WEB_HEADERS, Referer: 'https://www.investorgain.com/' },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as { reportTableData?: Record<string, any>[] };
    const rows = Array.isArray(json?.reportTableData) ? json.reportTableData : [];
    const out: HistoricalTrackerEntry[] = [];

    for (const r of rows) {
      const rawIpo = String(r.IPO || '');
      const cleanName = stripHtmlTags(rawIpo.replace(/<span[^>]*>[\s\S]*?<\/span>/gi, ' '));
      if (!cleanName) continue;

      const isSme =
        String(r['~IPO_Category'] || '').toUpperCase() === 'SME' ||
        />\s*SME\s*</i.test(rawIpo);
      const boardType: 'MAINBOARD' | 'SME' = isSme ? 'SME' : 'MAINBOARD';
      const { nse, bse } = parseInvestorGainSymbol(r.Symbol);
      const listingDate = normalizeChittorgarhDate(r['Listing Dt'], year);
      const listingYear = extractYearFromDate(listingDate) ?? year;

      const issuePrice = parseRupeeNumber(r.Price);
      const gmpText = stripHtmlTags(r.GMP);
      const gmpINR =
        gmpText.includes('--') || gmpText === '₹-' ? null : parseRupeeNumber(gmpText);
      const gmpPct =
        gmpINR !== null && issuePrice && issuePrice > 0
          ? Number(((gmpINR / issuePrice) * 100).toFixed(2))
          : gmpINR === 0
          ? 0
          : null;
      const estListingPriceINR =
        parseRupeeNumber(r['Est Price']) ??
        (gmpINR !== null && issuePrice ? Number((issuePrice + gmpINR).toFixed(2)) : null);

      const listRaw = stripHtmlTags(r['Listing Price']);
      const listingPrice = parseRupeeNumber(listRaw);
      const listPctMatch = listRaw.match(/\(\s*([-+]?\d+(?:\.\d+)?)%\s*\)/);
      let listingReturnPct =
        parseFiniteNum(r['~str_listing_gain_in_per']) ??
        (listPctMatch ? Number(listPctMatch[1]) : null);
      if (listingReturnPct === null && listingPrice !== null && issuePrice && issuePrice > 0) {
        listingReturnPct = Number((((listingPrice - issuePrice) / issuePrice) * 100).toFixed(2));
      }

      const listingDayCloseINR = parseRupeeNumber(r['Listing Day Close']);
      const issueSizeCr = parseRupeeNumber(r.Size);
      const subMatch = stripHtmlTags(r.Sub).match(/(\d+(?:\.\d+)?)x/i);
      const overallSubscription = subMatch ? Number(subMatch[1]) : null;
      const ratingRaw = parseFiniteNum(r['~srt_gmp_rating']);
      const gmpRating = ratingRaw && ratingRaw > 0 ? Math.min(5, ratingRaw) : null;
      const relUrl = r['~URLRewrite_Folder_Name'] ? String(r['~URLRewrite_Folder_Name']).trim() : '';
      const investorgainUrl = relUrl
        ? relUrl.startsWith('http')
          ? relUrl
          : `https://www.investorgain.com${relUrl}`
        : null;
      const igId = r['~id'] ? String(r['~id']) : normalizeNameKey(cleanName);

      out.push({
        id: `ig-${igId}`,
        companyName: cleanName,
        boardType,
        nseScripCode: nse,
        bseScripCode: bse,
        listingDate,
        listingYear,
        issueSizeCr,
        overallSubscription,
        issuePrice,
        gmpINR,
        gmpPct,
        estListingPriceINR,
        listingPrice,
        listingReturnPct,
        listingDayCloseINR,
        gmpRating,
        gmpUpdatedAt: r['~Last Updated'] ? stripHtmlTags(String(r['~Last Updated'])) : null,
        gmpSource: gmpINR !== null ? 'InvestorGain GMP Tracker' : null,
        investorgainUrl,
        ipocentralUrl: null,
      });
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchIpoCentralArchiveSlug(
  slug: string,
  boardType: 'MAINBOARD' | 'SME',
  year: number
): Promise<HistoricalTrackerEntry[]> {
  const pageUrl = `https://ipocentral.in/${slug}/`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(pageUrl, { headers: WEB_HEADERS, signal: controller.signal });
    if (!res.ok) return [];
    const html = await res.text();
    const out: HistoricalTrackerEntry[] = [];

    // 1. Parse primary data table where first header cell is "IPO" or "IPO Name"
    const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
    for (const tbl of tables) {
      const trs = tbl.match(/<tr[\s\S]*?<\/tr>/gi) || [];
      if (trs.length < 4) continue;
      const firstTr = trs[0];
      if (!firstTr) continue;
      const headers = [...firstTr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) =>
        stripHtmlTags(m[1])
      );
      if (!headers[0] || !/^ipo(?:\s+name)?$/i.test(headers[0])) continue;

      const dateIdx = headers.findIndex((h) => /listing\s*date/i.test(h));
      const issuePriceIdx = headers.findIndex((h) =>
        /issue\s*price|allotment\s*price|ipo\s*price/i.test(h)
      );
      const listingPriceIdx = headers.findIndex((h) =>
        /listing\s*price|listing-day\s*close/i.test(h)
      );
      const sizeIdx = headers.findIndex((h) => /issue\s*size/i.test(h));
      const subIdx = headers.findIndex((h) => /subscription/i.test(h));
      const returnIdx = headers.findIndex((h) => /return|change|p\/l/i.test(h));

      for (let i = 1; i < trs.length; i++) {
        const rawCells = [...trs[i].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => m[1]);
        if (rawCells.length < 2) continue;
        const companyName = stripHtmlTags(rawCells[0]).replace(/\s+IPO$/i, '').trim();
        if (!companyName || /^total$/i.test(companyName)) continue;

        const rowHref = extractHref(rawCells[0]);
        const ipocentralUrl = rowHref
          ? rowHref.startsWith('http')
            ? rowHref
            : `https://ipocentral.in${rowHref}`
          : pageUrl;

        const listingDate =
          dateIdx >= 0 ? normalizeChittorgarhDate(rawCells[dateIdx], year) : `${year}-06-15`;
        const listingYear = extractYearFromDate(listingDate) ?? year;
        const issuePrice = issuePriceIdx >= 0 ? parseAccountingOrFloat(rawCells[issuePriceIdx]) : null;
        const parsedListPrice =
          listingPriceIdx >= 0 ? parseAccountingOrFloat(rawCells[listingPriceIdx]) : null;
        const listingReturnPct =
          returnIdx >= 0 ? parseAccountingOrFloat(rawCells[returnIdx]) : null;
        const listingPrice =
          parsedListPrice ??
          (issuePrice !== null && listingReturnPct !== null
            ? Number((issuePrice * (1 + listingReturnPct / 100)).toFixed(2))
            : null);
        const issueSizeCr = sizeIdx >= 0 ? parseAccountingOrFloat(rawCells[sizeIdx]) : null;
        const overallSubscription = subIdx >= 0 ? parseAccountingOrFloat(rawCells[subIdx]) : null;

        out.push({
          id: `ic-${year}-${boardType.toLowerCase()}-${normalizeNameKey(companyName) || i}`,
          companyName,
          boardType,
          nseScripCode: null,
          bseScripCode: null,
          listingDate,
          listingYear,
          issueSizeCr,
          overallSubscription,
          issuePrice,
          gmpINR: null,
          gmpPct: null,
          estListingPriceINR: null,
          listingPrice,
          listingReturnPct,
          listingDayCloseINR: listingPriceIdx >= 0 && /close/i.test(headers[listingPriceIdx]) ? parsedListPrice : null,
          gmpRating: null,
          gmpUpdatedAt: null,
          gmpSource: null,
          investorgainUrl: null,
          ipocentralUrl,
        });
      }
      if (out.length > 0) break;
    }

    // 2. Fallback for sme-ipo-2019 / 2020 / 2021 directory pages that use <ul class="page-list">
    if (out.length === 0) {
      const lis = [
        ...html.matchAll(/<li[^>]*>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/li>/gi),
      ];
      for (const m of lis) {
        const href = m[1];
        if (!href.includes(slug)) continue;
        const rawTitle = stripHtmlTags(m[2])
          .replace(/\s*\([^)]*IPO\)/gi, '')
          .replace(/\s+IPO(?:\s+GMP.*)?$/i, '')
          .trim();
        if (!rawTitle) continue;
        out.push({
          id: `ic-${year}-${boardType.toLowerCase()}-${normalizeNameKey(rawTitle)}`,
          companyName: rawTitle,
          boardType,
          nseScripCode: null,
          bseScripCode: null,
          listingDate: `${year}-06-15`,
          listingYear: year,
          issueSizeCr: null,
          overallSubscription: null,
          issuePrice: null,
          gmpINR: null,
          gmpPct: null,
          estListingPriceINR: null,
          listingPrice: null,
          listingReturnPct: null,
          listingDayCloseINR: null,
          gmpRating: null,
          gmpUpdatedAt: null,
          gmpSource: null,
          investorgainUrl: null,
          ipocentralUrl: href.startsWith('http') ? href : `https://ipocentral.in${href}`,
        });
      }
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchArchiveForYears(
  years: number[]
): Promise<HistoricalTrackerEntry[]> {
  const tasks: Promise<HistoricalTrackerEntry[]>[] = [];
  for (const y of years) {
    tasks.push(fetchInvestorGainTrackerByYear(y));
    tasks.push(fetchIpoCentralArchiveSlug(`ipo-${y}`, 'MAINBOARD', y));
    tasks.push(fetchIpoCentralArchiveSlug(`sme-ipo-${y}`, 'SME', y));
  }
  const results = await Promise.all(tasks);
  const byKey = new Map<string, HistoricalTrackerEntry>();

  for (const batch of results) {
    for (const row of batch) {
      const nameKey = normalizeNameKey(row.companyName);
      if (!nameKey) continue;
      const key = `${row.listingYear}:${nameKey}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, row);
      } else {
        byKey.set(key, {
          ...existing,
          boardType: existing.boardType || row.boardType,
          nseScripCode: existing.nseScripCode || row.nseScripCode,
          bseScripCode: existing.bseScripCode || row.bseScripCode,
          listingDate:
            existing.listingDate && !existing.listingDate.endsWith('-06-15')
              ? existing.listingDate
              : row.listingDate || existing.listingDate,
          issueSizeCr: existing.issueSizeCr ?? row.issueSizeCr,
          overallSubscription: existing.overallSubscription ?? row.overallSubscription,
          issuePrice: existing.issuePrice ?? row.issuePrice,
          gmpINR: existing.gmpINR ?? row.gmpINR,
          gmpPct: existing.gmpPct ?? row.gmpPct,
          estListingPriceINR: existing.estListingPriceINR ?? row.estListingPriceINR,
          listingPrice: existing.listingPrice ?? row.listingPrice,
          listingReturnPct: existing.listingReturnPct ?? row.listingReturnPct,
          listingDayCloseINR: existing.listingDayCloseINR ?? row.listingDayCloseINR,
          gmpRating: existing.gmpRating ?? row.gmpRating,
          gmpUpdatedAt: existing.gmpUpdatedAt || row.gmpUpdatedAt,
          gmpSource: existing.gmpSource || row.gmpSource,
          investorgainUrl: existing.investorgainUrl || row.investorgainUrl,
          ipocentralUrl: existing.ipocentralUrl || row.ipocentralUrl,
        });
      }
    }
  }

  return Array.from(byKey.values());
}

async function fetchFullHistoricalIpos(
  forceRefreshCurrentYear = false
): Promise<HistoricalTrackerEntry[]> {
  const { year: currentYear } = getCurrentIndianFyParams();
  const pastYears: number[] = [];
  for (let y = IPO_ARCHIVE_START_YEAR; y < currentYear; y++) {
    pastYears.push(y);
  }

  let pastRows: HistoricalTrackerEntry[] = [];
  if (cachedPastArchive && Date.now() < cachedPastArchive.expiresAt) {
    pastRows = cachedPastArchive.rows;
  } else {
    pastRows = await fetchArchiveForYears(pastYears);
    if (pastRows.length > 0) {
      cachedPastArchive = {
        rows: pastRows,
        expiresAt: Date.now() + CACHE_TTL_ARCHIVE_MS,
      };
    } else if (cachedPastArchive) {
      pastRows = cachedPastArchive.rows;
    }
  }

  let currentRows: HistoricalTrackerEntry[] = [];
  if (
    !forceRefreshCurrentYear &&
    cachedCurrentYearArchive &&
    cachedCurrentYearArchive.year === currentYear &&
    Date.now() < cachedCurrentYearArchive.expiresAt
  ) {
    currentRows = cachedCurrentYearArchive.rows;
  } else {
    currentRows = await fetchArchiveForYears([currentYear]);
    if (currentRows.length > 0) {
      cachedCurrentYearArchive = {
        year: currentYear,
        rows: currentRows,
        expiresAt: Date.now() + CACHE_TTL_FEED_MS,
      };
    } else if (cachedCurrentYearArchive?.year === currentYear) {
      currentRows = cachedCurrentYearArchive.rows;
    }
  }

  const combined = new Map<string, HistoricalTrackerEntry>();
  for (const row of [...currentRows, ...pastRows]) {
    const key = `${row.listingYear}:${normalizeNameKey(row.companyName)}`;
    if (!combined.has(key)) combined.set(key, row);
  }
  return Array.from(combined.values());
}

function buildHistoricalLookup(rows: HistoricalTrackerEntry[]) {
  const byNse = new Map<string, HistoricalTrackerEntry>();
  const byBse = new Map<string, HistoricalTrackerEntry>();
  const byName = new Map<string, HistoricalTrackerEntry>();
  for (const r of rows) {
    if (r.nseScripCode) byNse.set(r.nseScripCode.toUpperCase(), r);
    if (r.bseScripCode) byBse.set(r.bseScripCode, r);
    const k = normalizeNameKey(r.companyName);
    if (k && !byName.has(k)) byName.set(k, r);
  }
  return (item: {
    symbol?: string | null;
    bseScripCode?: string | null;
    companyName?: string | null;
    companyShortName?: string | null;
  }): HistoricalTrackerEntry | undefined => {
    if (item.symbol && byNse.has(item.symbol.toUpperCase())) {
      return byNse.get(item.symbol.toUpperCase())!;
    }
    if (item.bseScripCode && byBse.has(item.bseScripCode)) {
      return byBse.get(item.bseScripCode)!;
    }
    const k1 = normalizeNameKey(item.companyName);
    if (k1 && byName.has(k1)) return byName.get(k1)!;
    const k2 = normalizeNameKey(item.companyShortName);
    if (k2 && byName.has(k2)) return byName.get(k2)!;
    return undefined;
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapGrowwListItem(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any,
  phase: IpoPhase,
  lookupCh: ReturnType<typeof buildChittorgarhLookup>,
  lookupGmp: ReturnType<typeof buildGmpLookup>
): IpoSummaryItem {
  const companyName = String(raw.companyName || raw.companyShortName || raw.symbol || 'Unknown IPO');
  const symbol = String(raw.symbol || normalizeNameKey(companyName).toUpperCase().slice(0, 10) || 'IPO');
  const ch = lookupCh({ isin: raw.isin, symbol, companyName });
  const gmp = lookupGmp(companyName) ?? lookupGmp(raw.companyShortName);

  const regularCat = Array.isArray(raw.categories)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? raw.categories.find((c: any) => c?.category === 'IND') || raw.categories[0]
    : null;

  const minPrice = parseFiniteNum(regularCat?.minPrice) ?? ch?.minPrice ?? parseFiniteNum(raw.issuePrice);
  const maxPrice = parseFiniteNum(regularCat?.maxPrice) ?? ch?.maxPrice ?? parseFiniteNum(raw.issuePrice);
  const issuePrice = parseFiniteNum(raw.issuePrice) ?? maxPrice ?? minPrice;
  const lotSize = parseFiniteNum(regularCat?.lotSize) ?? parseFiniteNum(raw.lotSize);
  const minBidQty = parseFiniteNum(regularCat?.minBidQuantity) ?? lotSize;
  const minInvestmentINR =
    minBidQty && (maxPrice || issuePrice)
      ? Math.round(minBidQty * (maxPrice || issuePrice || 0))
      : null;

  const listingPrice = parseFiniteNum(raw.listingPrice);
  let listingReturnPct = parseFiniteNum(raw.listingReturn);
  if (listingReturnPct === null && listingPrice !== null && issuePrice && issuePrice > 0) {
    listingReturnPct = Number((((listingPrice - issuePrice) / issuePrice) * 100).toFixed(2));
  }

  const openingDate =
    normalizeChittorgarhDate(raw.openingDate) ??
    formatDateYmdFromEpoch(raw.bidStartTimestamp) ??
    ch?.openDate ??
    null;
  const closingDate =
    normalizeChittorgarhDate(raw.closingDate) ??
    formatDateYmdFromEpoch(raw.bidEndTimestamp) ??
    ch?.closeDate ??
    null;
  const allotmentDate = normalizeChittorgarhDate(raw.allotmentDate) ?? null;
  const listingDate =
    formatDateYmdFromEpoch(raw.listingTimestamp) ??
    ch?.listingDate ??
    null;
  const listingYear =
    extractYearFromDate(listingDate) ??
    extractYearFromDate(closingDate) ??
    extractYearFromDate(openingDate);

  const isListed = Boolean(raw.isListed || listingPrice !== null);
  const listingStatus: IpoSummaryItem['listingStatus'] =
    phase === 'ONGOING'
      ? 'OPEN'
      : phase === 'UPCOMING'
      ? 'UPCOMING'
      : isListed
      ? 'LISTED'
      : 'CLOSED_AWAITING_LISTING';

  const sourceUrls: string[] = [];
  if (raw.searchId) sourceUrls.push(`https://groww.in/ipo/${raw.searchId}`);
  if (ch?.url) sourceUrls.push(ch.url);

  const gmpMetrics = computeGmpMetrics(gmp, maxPrice ?? issuePrice ?? minPrice, lotSize);

  const exchangesArr = ch?.exchanges?.length
    ? ch.exchanges
    : raw.isSme
    ? ['NSE SME']
    : ['NSE', 'BSE'];
  const boardTypeVal: 'MAINBOARD' | 'SME' = raw.isSme ? 'SME' : ch?.boardType ?? 'MAINBOARD';
  const listingGroups = exchangesArr.map((ex) => {
    const up = ex.toUpperCase();
    if (up.includes('SME') || up.includes('EMERGE')) return ex;
    if (up.includes('NSE')) return boardTypeVal === 'SME' ? 'NSE Emerge (SME)' : 'NSE Mainboard';
    if (up.includes('BSE')) return boardTypeVal === 'SME' ? 'BSE SME' : 'BSE Mainboard';
    return ex;
  });
  if (gmp?.investorgainUrl && !sourceUrls.includes(gmp.investorgainUrl)) {
    sourceUrls.push(gmp.investorgainUrl);
  }

  return {
    id: String(raw.searchId || symbol),
    growwSlug: raw.searchId ? String(raw.searchId) : null,
    chittorgarhUrl: ch?.url ?? null,
    symbol,
    companyName,
    companyShortName: String(raw.companyShortName || companyName),
    phase,
    listingStatus,
    boardType: boardTypeVal,
    isin: raw.isin || ch?.isin || null,
    logoUrl: raw.logoUrl || null,
    sector: raw.sector || null,
    pricingMethod: ch?.pricingMethod ?? 'Bookbuilding',
    minPrice,
    maxPrice,
    issuePrice,
    listingPrice,
    listingReturnPct,
    lotSize,
    minBidQty,
    minInvestmentINR,
    issueSizeCr: ch?.issueSizeCr ?? null,
    freshCapitalCr: ch?.freshCapitalCr ?? null,
    freshCapitalPct: ch?.freshCapitalPct ?? null,
    ofsCr: ch?.ofsCr ?? null,
    ofsPct: ch?.ofsPct ?? null,
    overallSubscription: parseFiniteNum(raw.overallSubscription) ?? gmp?.subRef ?? null,
    openingDate,
    closingDate,
    allotmentDate,
    listingDate,
    exchanges: exchangesArr,
    listingGroups,
    leadManager: ch?.leadManager ?? null,
    leadManagers: ch?.leadManager ? [ch.leadManager] : [],
    registrar: raw.registrar || null,
    rtaLink: raw.rtaLink?.trim() || null,
    documentUrl: raw.documentUrl?.trim() || null,
    bseScripCode: ch?.bseScripCode ?? null,
    nseScripCode: ch?.nseScripCode ?? symbol,
    isPreApply: Boolean(raw.isPreApply),
    isListed,
    bannerText: raw.bannerText || null,
    sourceUrls,
    ...gmpMetrics,
    listingYear,
    listingDayCloseINR: null,
    investorgainUrl: gmp?.investorgainUrl ?? null,
    ipocentralUrl: null,
  };
}

async function fetchGrowwNextData(url: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(url, { headers: WEB_HEADERS, signal: controller.signal });
    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m?.[1]) return null;
    const parsed = JSON.parse(m[1]) as { props?: { pageProps?: Record<string, unknown> } };
    return parsed?.props?.pageProps ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getLiveIpoFeed(forceRefresh = false): Promise<IpoWebFeedSnapshot> {
  if (!forceRefresh && cachedFeed && Date.now() < cachedFeed.expiresAt) {
    return cachedFeed.snapshot;
  }

  const [growwProps, chRows, gmpResult, histRows] = await Promise.all([
    fetchGrowwNextData(GROWW_IPO_LIST_URL),
    fetchChittorgarhAll(forceRefresh),
    fetchLiveGmpAll(forceRefresh),
    fetchFullHistoricalIpos(forceRefresh),
  ]);

  const lookupCh = buildChittorgarhLookup(chRows);
  const lookupGmp = buildGmpLookup(gmpResult.rows);
  const lookupHist = buildHistoricalLookup(histRows);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const openRaw = Array.isArray((growwProps as any)?.openDataList)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? ((growwProps as any).openDataList as any[])
    : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const upcomingRaw = Array.isArray((growwProps as any)?.upcomingDataList)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? ((growwProps as any).upcomingDataList as any[])
    : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const closedRaw = Array.isArray((growwProps as any)?.closedDataList)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? ((growwProps as any).closedDataList as any[])
    : [];

  const ongoing = openRaw.map((r) => mapGrowwListItem(r, 'ONGOING', lookupCh, lookupGmp));
  const upcoming = upcomingRaw.map((r) => mapGrowwListItem(r, 'UPCOMING', lookupCh, lookupGmp));
  const listed = closedRaw
    .map((r) => mapGrowwListItem(r, 'LISTED', lookupCh, lookupGmp))
    .map((item) => {
      const h = lookupHist(item);
      if (!h) return item;
      const gmpINR = item.gmpINR ?? h.gmpINR;
      const refPrice = item.issuePrice ?? item.maxPrice ?? h.issuePrice;
      const gmpPct =
        item.gmpPct ??
        (gmpINR !== null && refPrice && refPrice > 0
          ? Number(((gmpINR / refPrice) * 100).toFixed(2))
          : h.gmpPct);
      const estListingPriceINR =
        item.estListingPriceINR ??
        h.estListingPriceINR ??
        (gmpINR !== null && refPrice ? Number((refPrice + gmpINR).toFixed(2)) : null);
      const estLotGainINR =
        item.estLotGainINR ??
        (gmpINR !== null && item.lotSize ? Math.round(gmpINR * item.lotSize) : null);
      const nextSources = [...item.sourceUrls];
      if (h.investorgainUrl && !nextSources.includes(h.investorgainUrl)) {
        nextSources.push(h.investorgainUrl);
      }
      if (h.ipocentralUrl && !nextSources.includes(h.ipocentralUrl)) {
        nextSources.push(h.ipocentralUrl);
      }
      return {
        ...item,
        issueSizeCr: item.issueSizeCr ?? h.issueSizeCr,
        overallSubscription: item.overallSubscription ?? h.overallSubscription,
        listingPrice: item.listingPrice ?? h.listingPrice,
        listingReturnPct: item.listingReturnPct ?? h.listingReturnPct,
        listingDate: item.listingDate ?? h.listingDate,
        listingYear: item.listingYear ?? h.listingYear,
        listingDayCloseINR: item.listingDayCloseINR ?? h.listingDayCloseINR,
        bseScripCode: item.bseScripCode ?? h.bseScripCode,
        nseScripCode: item.nseScripCode ?? h.nseScripCode,
        gmpINR,
        gmpPct,
        estListingPriceINR,
        estLotGainINR,
        gmpRating: item.gmpRating ?? h.gmpRating,
        gmpUpdatedAt: item.gmpUpdatedAt || h.gmpUpdatedAt,
        gmpSource: item.gmpSource || h.gmpSource,
        investorgainUrl: h.investorgainUrl ?? item.investorgainUrl ?? null,
        ipocentralUrl: h.ipocentralUrl,
        sourceUrls: nextSources,
      };
    });

  // Merge any additional Chittorgarh upcoming / live IPOs not present in Groww's list
  const seenKeys = new Set<string>(
    [...ongoing, ...upcoming, ...listed].flatMap((i) =>
      [normalizeNameKey(i.companyName), normalizeNameKey(i.companyShortName)].filter(Boolean)
    )
  );
  const seenSymbols = new Set<string>(
    [...ongoing, ...upcoming, ...listed]
      .flatMap((i) => [i.nseScripCode, i.bseScripCode])
      .filter((s): s is string => Boolean(s))
      .map((s) => s.toUpperCase())
  );
  const todayYmd = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  for (const ch of chRows) {
    const key = normalizeNameKey(ch.companyName);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    const openYmd = ch.openDate;
    const closeYmd = ch.closeDate;
    const listYmd = ch.listingDate;

    let phase: IpoPhase = 'UPCOMING';
    let listingStatus: IpoSummaryItem['listingStatus'] = 'UPCOMING';
    if (openYmd && closeYmd && openYmd <= todayYmd && todayYmd <= closeYmd) {
      phase = 'ONGOING';
      listingStatus = 'OPEN';
    } else if (closeYmd && closeYmd < todayYmd) {
      phase = 'LISTED';
      listingStatus = listYmd && listYmd <= todayYmd ? 'LISTED' : 'CLOSED_AWAITING_LISTING';
    }

    const slugGuess = ch.url
      ? ch.url.split('/').filter(Boolean).slice(-2, -1)[0] || key
      : key;

    const h = lookupHist({
      symbol: ch.nseScripCode,
      bseScripCode: ch.bseScripCode,
      companyName: ch.companyName,
    });
    const gmp = lookupGmp(ch.companyName);
    const gmpMetrics = computeGmpMetrics(gmp, ch.maxPrice ?? ch.minPrice, gmp?.lotSizeRef ?? null);
    const gmpINR = gmpMetrics.gmpINR ?? h?.gmpINR ?? null;
    const refPrice = ch.maxPrice ?? ch.minPrice ?? h?.issuePrice ?? null;
    const gmpPct =
      gmpMetrics.gmpPct ??
      (gmpINR !== null && refPrice && refPrice > 0
        ? Number(((gmpINR / refPrice) * 100).toFixed(2))
        : h?.gmpPct ?? null);
    const estListingPriceINR =
      gmpMetrics.estListingPriceINR ??
      h?.estListingPriceINR ??
      (gmpINR !== null && refPrice ? Number((refPrice + gmpINR).toFixed(2)) : null);

    const sourceUrls: string[] = [];
    if (ch.url) sourceUrls.push(ch.url);
    if (h?.investorgainUrl) sourceUrls.push(h.investorgainUrl);
    if (h?.ipocentralUrl) sourceUrls.push(h.ipocentralUrl);

    const chExchanges = ch.exchanges.length > 0 ? ch.exchanges : ['NSE', 'BSE'];
    const chListingGroups = chExchanges.map((ex) => {
      const up = ex.toUpperCase();
      if (up.includes('SME') || up.includes('EMERGE')) return ex;
      if (up.includes('NSE')) return ch.boardType === 'SME' ? 'NSE Emerge (SME)' : 'NSE Mainboard';
      if (up.includes('BSE')) return ch.boardType === 'SME' ? 'BSE SME' : 'BSE Mainboard';
      return ex;
    });
    if (gmp?.investorgainUrl && !sourceUrls.includes(gmp.investorgainUrl)) {
      sourceUrls.push(gmp.investorgainUrl);
    }

    const item: IpoSummaryItem = {
      id: `ch-${slugGuess}`,
      growwSlug: null,
      chittorgarhUrl: ch.url,
      symbol: ch.nseScripCode || key.toUpperCase().slice(0, 10),
      companyName: ch.companyName,
      companyShortName: ch.companyName,
      phase,
      listingStatus,
      boardType: ch.boardType,
      isin: ch.isin,
      logoUrl: null,
      sector: null,
      pricingMethod: ch.pricingMethod,
      minPrice: ch.minPrice ?? h?.issuePrice ?? null,
      maxPrice: ch.maxPrice ?? h?.issuePrice ?? null,
      issuePrice: ch.maxPrice ?? ch.minPrice ?? h?.issuePrice ?? null,
      listingPrice: h?.listingPrice ?? null,
      listingReturnPct: h?.listingReturnPct ?? null,
      lotSize: gmp?.lotSizeRef ?? null,
      minBidQty: gmp?.lotSizeRef ?? null,
      minInvestmentINR:
        gmp?.lotSizeRef && (ch.maxPrice ?? ch.minPrice)
          ? Math.round(gmp.lotSizeRef * (ch.maxPrice ?? ch.minPrice ?? 0))
          : null,
      issueSizeCr: ch.issueSizeCr ?? h?.issueSizeCr ?? null,
      freshCapitalCr: ch.freshCapitalCr,
      freshCapitalPct: ch.freshCapitalPct,
      ofsCr: ch.ofsCr,
      ofsPct: ch.ofsPct,
      overallSubscription: gmp?.subRef ?? h?.overallSubscription ?? null,
      openingDate: openYmd,
      closingDate: closeYmd,
      allotmentDate: null,
      listingDate: listYmd ?? h?.listingDate ?? null,
      exchanges: chExchanges,
      listingGroups: chListingGroups,
      leadManager: ch.leadManager,
      leadManagers: ch.leadManager ? [ch.leadManager] : [],
      registrar: null,
      rtaLink: null,
      documentUrl: null,
      bseScripCode: ch.bseScripCode ?? h?.bseScripCode ?? null,
      nseScripCode: ch.nseScripCode ?? h?.nseScripCode ?? null,
      isPreApply: false,
      isListed: listingStatus === 'LISTED',
      bannerText: null,
      sourceUrls,
      ...gmpMetrics,
      gmpINR,
      gmpPct,
      estListingPriceINR,
      gmpRating: gmpMetrics.gmpRating ?? h?.gmpRating ?? null,
      gmpUpdatedAt: gmpMetrics.gmpUpdatedAt || h?.gmpUpdatedAt || null,
      gmpSource: gmpMetrics.gmpSource || h?.gmpSource || null,
      listingYear: extractYearFromDate(listYmd ?? openYmd) ?? h?.listingYear ?? null,
      listingDayCloseINR: h?.listingDayCloseINR ?? null,
      investorgainUrl: gmp?.investorgainUrl ?? h?.investorgainUrl ?? null,
      ipocentralUrl: h?.ipocentralUrl ?? null,
    };

    if (item.nseScripCode) seenSymbols.add(item.nseScripCode.toUpperCase());
    if (item.bseScripCode) seenSymbols.add(item.bseScripCode.toUpperCase());

    if (phase === 'ONGOING') ongoing.push(item);
    else if (phase === 'UPCOMING') upcoming.push(item);
    else listed.push(item);
  }

  // Merge all historical Mainboard & SME Listed IPOs from 2021 onwards (InvestorGain 377 + IPOCentral)
  for (const h of histRows) {
    const key = normalizeNameKey(h.companyName);
    if (!key) continue;
    const symHit =
      (h.nseScripCode && seenSymbols.has(h.nseScripCode.toUpperCase())) ||
      (h.bseScripCode && seenSymbols.has(h.bseScripCode.toUpperCase()));
    if (seenKeys.has(key) || symHit) continue;
    seenKeys.add(key);
    if (h.nseScripCode) seenSymbols.add(h.nseScripCode.toUpperCase());
    if (h.bseScripCode) seenSymbols.add(h.bseScripCode.toUpperCase());

    // Prefer live GMP table match if active in 331/IPOWatch, otherwise use Tracker 377 historical GMP
    const liveGmp = lookupGmp(h.companyName);
    const liveMetrics = liveGmp
      ? computeGmpMetrics(liveGmp, h.issuePrice, liveGmp.lotSizeRef)
      : null;

    const sourceUrls: string[] = [];
    if (h.investorgainUrl) sourceUrls.push(h.investorgainUrl);
    if (h.ipocentralUrl) sourceUrls.push(h.ipocentralUrl);

    const sym = h.nseScripCode || h.bseScripCode || key.toUpperCase().slice(0, 10);
    listed.push({
      id: h.id,
      growwSlug: null,
      chittorgarhUrl: null,
      symbol: sym,
      companyName: h.companyName,
      companyShortName: h.companyName,
      phase: 'LISTED',
      listingStatus: 'LISTED',
      boardType: h.boardType,
      isin: null,
      logoUrl: null,
      sector: null,
      pricingMethod: h.boardType === 'SME' ? 'SME Issue' : 'Bookbuilding',
      minPrice: h.issuePrice,
      maxPrice: h.issuePrice,
      issuePrice: h.issuePrice,
      listingPrice: h.listingPrice,
      listingReturnPct: h.listingReturnPct,
      lotSize: liveGmp?.lotSizeRef ?? null,
      minBidQty: liveGmp?.lotSizeRef ?? null,
      minInvestmentINR:
        liveGmp?.lotSizeRef && h.issuePrice ? Math.round(liveGmp.lotSizeRef * h.issuePrice) : null,
      issueSizeCr: h.issueSizeCr,
      freshCapitalCr: null,
      freshCapitalPct: null,
      ofsCr: null,
      ofsPct: null,
      overallSubscription: h.overallSubscription ?? liveGmp?.subRef ?? null,
      openingDate: null,
      closingDate: null,
      allotmentDate: null,
      listingDate: h.listingDate,
      exchanges: h.boardType === 'SME' ? ['NSE SME / BSE SME'] : ['NSE', 'BSE'],
      listingGroups: h.boardType === 'SME' ? ['NSE Emerge / BSE SME'] : ['NSE Mainboard', 'BSE Mainboard'],
      leadManager: null,
      leadManagers: [],
      registrar: null,
      rtaLink: null,
      documentUrl: null,
      bseScripCode: h.bseScripCode,
      nseScripCode: h.nseScripCode,
      isPreApply: false,
      isListed: true,
      bannerText: null,
      sourceUrls,
      gmpINR: liveMetrics?.gmpINR ?? h.gmpINR,
      gmpPct: liveMetrics?.gmpPct ?? h.gmpPct,
      estListingPriceINR: liveMetrics?.estListingPriceINR ?? h.estListingPriceINR,
      estLotGainINR: liveMetrics?.estLotGainINR ?? null,
      gmpLowINR: liveMetrics?.gmpLowINR ?? null,
      gmpHighINR: liveMetrics?.gmpHighINR ?? null,
      gmpTrend: liveMetrics?.gmpTrend ?? null,
      gmpRating: liveMetrics?.gmpRating ?? h.gmpRating,
      gmpUpdatedAt: liveMetrics?.gmpUpdatedAt ?? h.gmpUpdatedAt,
      gmpSource: liveMetrics?.gmpSource ?? h.gmpSource,
      listingYear: h.listingYear,
      listingDayCloseINR: h.listingDayCloseINR,
      investorgainUrl: h.investorgainUrl,
      ipocentralUrl: h.ipocentralUrl,
    });
  }

  // Sort Listed IPOs chronologically descending (newest 2026 down to 2021)
  listed.sort((a, b) => {
    const da = a.listingDate || a.closingDate || a.openingDate || `${a.listingYear ?? 0}-01-01`;
    const db = b.listingDate || b.closingDate || b.openingDate || `${b.listingYear ?? 0}-01-01`;
    return db.localeCompare(da);
  });

  const allItems = [...ongoing, ...upcoming, ...listed];
  const mainboardCount = allItems.filter((i) => i.boardType === 'MAINBOARD').length;
  const smeCount = allItems.filter((i) => i.boardType === 'SME').length;

  const sources: string[] = [];
  if (growwProps) sources.push('Groww Live IPO Desk');
  if (chRows.length > 0) sources.push('Chittorgarh IPO Database');
  if (histRows.length > 0) sources.push(`InvestorGain & IPOCentral Archive (${IPO_ARCHIVE_START_YEAR}–${getCurrentIndianFyParams().year})`);
  for (const s of gmpResult.sources) sources.push(s);

  const snapshot: IpoWebFeedSnapshot = {
    fetchedAt: new Date().toISOString(),
    sources: sources.length > 0 ? sources : ['Live Web Feed Unavailable'],
    counts: {
      ongoing: ongoing.length,
      upcoming: upcoming.length,
      listed: listed.length,
      mainboard: mainboardCount,
      sme: smeCount,
      total: allItems.length,
    },
    ongoing,
    upcoming,
    listed,
  };

  if (allItems.length > 0) {
    cachedFeed = { snapshot, expiresAt: Date.now() + CACHE_TTL_FEED_MS };
  }
  return snapshot;
}

export async function getLiveIpoDetail(
  idOrSlug: string,
  forceRefresh = false
): Promise<IpoDetailData | null> {
  const cleanId = idOrSlug.trim();
  if (!cleanId) return null;

  if (!forceRefresh) {
    const hit = detailCache.get(cleanId);
    if (hit && Date.now() < hit.expiresAt) return hit.data;
  }

  const [feed, chRows, gmpResult] = await Promise.all([
    getLiveIpoFeed(false),
    fetchChittorgarhAll(false),
    fetchLiveGmpAll(forceRefresh),
  ]);
  const allSummaries = [...feed.ongoing, ...feed.upcoming, ...feed.listed];
  const matchedSummary = allSummaries.find(
    (item) => item.id === cleanId || item.growwSlug === cleanId || item.symbol === cleanId
  );

  const growwSlug = matchedSummary?.growwSlug ?? (cleanId.startsWith('ch-') ? null : cleanId);
  const chLookup = buildChittorgarhLookup(chRows);
  const gmpLookup = buildGmpLookup(gmpResult.rows);

  if (growwSlug) {
    const pageProps = await fetchGrowwNextData(`https://groww.in/ipo/${encodeURIComponent(growwSlug)}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (pageProps as any)?.ipoData;
    if (d) {
      const ch = chLookup({
        isin: d.isin,
        symbol: d.symbol,
        companyName: d.companyName || d.companyShortName,
      });

      const issueSizeRaw = parseFiniteNum(d.issueSize);
      const issueSizeCr =
        issueSizeRaw !== null
          ? Number((issueSizeRaw / 1e7).toFixed(2))
          : matchedSummary?.issueSizeCr ?? ch?.issueSizeCr ?? null;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const categories: IpoCategoryBid[] = Array.isArray(d.categories)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? d.categories.map((c: any) => {
            const lSize = parseFiniteNum(c.lotSize) ?? parseFiniteNum(d.lotSize) ?? 1;
            const minQty = parseFiniteNum(c.minBidQuantity) ?? lSize;
            const minP = parseFiniteNum(c.minPrice) ?? parseFiniteNum(d.minPrice) ?? 0;
            const maxP = parseFiniteNum(c.maxPrice) ?? parseFiniteNum(d.maxPrice) ?? minP;
            return {
              category: String(c.category || 'IND'),
              categoryLabel: String(c.categoryLabel || c.category || 'Regular'),
              categorySubText: String(c.categorySubText || ''),
              lotSize: lSize,
              minBidQuantity: minQty,
              minPrice: minP,
              maxPrice: maxP,
              categoryDiscount: parseFiniteNum(c.categoryDiscount) ?? 0,
              cutOffTime: c.cutOffTime || null,
              isCategoryActive: Boolean(c.isCategoryActive),
              minInvestmentINR: Math.round(minQty * maxP),
            };
          })
        : [];

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const subscriptionRates: IpoSubscriptionTier[] = Array.isArray(d.subscriptionRates)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? d.subscriptionRates.map((s: any) => ({
            category: String(s.category || ''),
            categoryName: String(s.categoryName || s.category || ''),
            subscriptionRate: parseFiniteNum(s.subscriptionRate),
          }))
        : [];

      const totalSub =
        subscriptionRates.find((s) => s.category.toUpperCase() === 'TOTAL')?.subscriptionRate ??
        matchedSummary?.overallSubscription ??
        null;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const financials: IpoFinancialSeries[] = Array.isArray(d.financials)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? d.financials.map((f: any) => ({
            title: String(f.title || 'Metric'),
            yearly: (f.yearly && typeof f.yearly === 'object' ? f.yearly : {}) as Record<
              string,
              number
            >,
            quarterly: (f.quarterly && typeof f.quarterly === 'object'
              ? f.quarterly
              : {}) as Record<string, number>,
          }))
        : [];

      const minPrice = parseFiniteNum(d.minPrice) ?? matchedSummary?.minPrice ?? ch?.minPrice ?? null;
      const maxPrice = parseFiniteNum(d.maxPrice) ?? matchedSummary?.maxPrice ?? ch?.maxPrice ?? null;
      const issuePrice = parseFiniteNum(d.issuePrice) ?? matchedSummary?.issuePrice ?? maxPrice;
      const listingPrice = parseFiniteNum(d.listing?.listingPrice) ?? matchedSummary?.listingPrice ?? null;
      let listingReturnPct = matchedSummary?.listingReturnPct ?? null;
      if (listingReturnPct === null && listingPrice !== null && issuePrice && issuePrice > 0) {
        listingReturnPct = Number((((listingPrice - issuePrice) / issuePrice) * 100).toFixed(2));
      }

      const lotSize = parseFiniteNum(d.lotSize) ?? matchedSummary?.lotSize ?? categories[0]?.lotSize ?? null;
      const minBidQty =
        parseFiniteNum(d.minBidQuantity) ??
        parseFiniteNum(d.minBidQty) ??
        matchedSummary?.minBidQty ??
        lotSize;
      const minInvestmentINR =
        minBidQty && (maxPrice || issuePrice)
          ? Math.round(minBidQty * (maxPrice || issuePrice || 0))
          : matchedSummary?.minInvestmentINR ?? null;

      const rawStatus = String(d.status || '').toUpperCase();
      let phase: IpoPhase = matchedSummary?.phase ?? 'UPCOMING';
      if (rawStatus === 'ACTIVE' || rawStatus === 'OPEN') phase = 'ONGOING';
      else if (rawStatus === 'LISTED' || rawStatus === 'CLOSED' || rawStatus === 'ALLOTED') {
        phase = 'LISTED';
      }

      const listedOn: string[] = Array.isArray(d.listing?.listedOn) && d.listing.listedOn.length > 0
        ? d.listing.listedOn
        : matchedSummary?.exchanges ?? ch?.exchanges ?? ['NSE', 'BSE'];

      const sourceUrls = [`https://groww.in/ipo/${growwSlug}`];
      if (ch?.url) sourceUrls.push(ch.url);
      if (matchedSummary?.investorgainUrl) sourceUrls.push(matchedSummary.investorgainUrl);
      if (matchedSummary?.ipocentralUrl) sourceUrls.push(matchedSummary.ipocentralUrl);

      const matchedGmp =
        gmpLookup(d.companyName) ??
        gmpLookup(d.companyShortName) ??
        gmpLookup(matchedSummary?.companyName);
      const gmpMetrics = matchedGmp
        ? computeGmpMetrics(matchedGmp, issuePrice ?? maxPrice ?? minPrice, lotSize)
        : {
            gmpINR: matchedSummary?.gmpINR ?? null,
            gmpPct: matchedSummary?.gmpPct ?? null,
            estListingPriceINR: matchedSummary?.estListingPriceINR ?? null,
            estLotGainINR: matchedSummary?.estLotGainINR ?? null,
            gmpLowINR: matchedSummary?.gmpLowINR ?? null,
            gmpHighINR: matchedSummary?.gmpHighINR ?? null,
            gmpTrend: matchedSummary?.gmpTrend ?? null,
            gmpRating: matchedSummary?.gmpRating ?? null,
            gmpUpdatedAt: matchedSummary?.gmpUpdatedAt ?? null,
            gmpSource: matchedSummary?.gmpSource ?? null,
          };

      const detail: IpoDetailData = {
        id: matchedSummary?.id ?? growwSlug,
        growwSlug,
        chittorgarhUrl: ch?.url ?? matchedSummary?.chittorgarhUrl ?? null,
        symbol: String(d.symbol || matchedSummary?.symbol || growwSlug.toUpperCase()),
        companyName: String(d.companyName || matchedSummary?.companyName || growwSlug),
        companyShortName: String(d.companyShortName || matchedSummary?.companyShortName || ''),
        phase,
        listingStatus:
          phase === 'ONGOING'
            ? 'OPEN'
            : phase === 'UPCOMING'
            ? 'UPCOMING'
            : listingPrice !== null || rawStatus === 'LISTED'
            ? 'LISTED'
            : 'CLOSED_AWAITING_LISTING',
        boardType: d.isSme ? 'SME' : matchedSummary?.boardType ?? ch?.boardType ?? 'MAINBOARD',
        isin: d.isin || matchedSummary?.isin || ch?.isin || null,
        logoUrl: d.logoUrl || matchedSummary?.logoUrl || null,
        sector: d.sector || matchedSummary?.sector || null,
        pricingMethod: ch?.pricingMethod ?? matchedSummary?.pricingMethod ?? 'Bookbuilding',
        minPrice,
        maxPrice,
        issuePrice,
        listingPrice,
        listingReturnPct,
        lotSize,
        minBidQty,
        minInvestmentINR,
        issueSizeCr,
        freshCapitalCr: matchedSummary?.freshCapitalCr ?? ch?.freshCapitalCr ?? null,
        freshCapitalPct: matchedSummary?.freshCapitalPct ?? ch?.freshCapitalPct ?? null,
        ofsCr: matchedSummary?.ofsCr ?? ch?.ofsCr ?? null,
        ofsPct: matchedSummary?.ofsPct ?? ch?.ofsPct ?? null,
        overallSubscription: totalSub,
        openingDate: normalizeChittorgarhDate(d.startDate) ?? matchedSummary?.openingDate ?? null,
        closingDate: normalizeChittorgarhDate(d.endDate) ?? matchedSummary?.closingDate ?? null,
        allotmentDate: normalizeChittorgarhDate(d.allotmentDate) ?? matchedSummary?.allotmentDate ?? null,
        listingDate: normalizeChittorgarhDate(d.listingDate) ?? matchedSummary?.listingDate ?? null,
        exchanges: listedOn,
        leadManager: matchedSummary?.leadManager ?? ch?.leadManager ?? null,
        registrar: d.registrar || matchedSummary?.registrar || null,
        rtaLink: d.rtaLink?.trim() || matchedSummary?.rtaLink || null,
        documentUrl: d.documentUrl?.trim() || matchedSummary?.documentUrl || null,
        bseScripCode: d.listing?.bseScripCode || ch?.bseScripCode || null,
        nseScripCode: d.listing?.nseScripCode || ch?.nseScripCode || d.symbol || null,
        isPreApply: Boolean(d.preApplyOpen || matchedSummary?.isPreApply),
        isListed: listingPrice !== null || rawStatus === 'LISTED',
        bannerText: d.bannerText || matchedSummary?.bannerText || null,
        sourceUrls,
        ...gmpMetrics,
        listingYear: matchedSummary?.listingYear ?? extractYearFromDate(normalizeChittorgarhDate(d.listingDate) ?? matchedSummary?.listingDate) ?? null,
        listingDayCloseINR: matchedSummary?.listingDayCloseINR ?? null,
        investorgainUrl: matchedSummary?.investorgainUrl ?? null,
        ipocentralUrl: matchedSummary?.ipocentralUrl ?? null,
        faceValue: parseFiniteNum(d.faceValue),
        tickSize: parseFiniteNum(d.tickSize),
        cutOffPrice: parseFiniteNum(d.cutOffPrice),
        issueType: d.issueType || 'EQUITY',
        dailyStartTime: d.dailyStartTime || null,
        dailyEndTime: d.dailyEndTime || null,
        lastBidPlaceTime: d.lastBidPlaceTime || null,
        t1ModStartDate: d.t1ModStartDate || null,
        t1ModEndDate: d.t1ModEndDate || null,
        t1ModStartTime: d.t1ModStartTime || null,
        t1ModEndTime: d.t1ModEndTime || null,
        isAllotmentAnnounced: Boolean(d.isAllotmentAnnounced),
        subscriptionUpdatedAt: d.subscriptionUpdatedAt || null,
        applicationDetails: d.applicationDetails || null,
        aboutCompany:
          d.aboutCompany && typeof d.aboutCompany === 'object'
            ? {
                yearFounded: d.aboutCompany.yearFounded,
                managingDirector: d.aboutCompany.managingDirector,
                aboutCompany: d.aboutCompany.aboutCompany,
              }
            : null,
        categories,
        subscriptionRates,
        financials,
        pros: Array.isArray(d.pros) ? d.pros.map(String) : [],
        cons: Array.isArray(d.cons) ? d.cons.map(String) : [],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        faqs: Array.isArray(d.faqs)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ? d.faqs.map((q: any) => ({
              question: String(q.question || ''),
              answer: String(q.answer || ''),
            }))
          : [],
        peerList: Array.isArray(d.peerList) ? d.peerList : null,
        fetchedAt: new Date().toISOString(),
      };

      const enrichedDetail = await enrichIpoDetailFromWeb(detail);
      detailCache.set(cleanId, { data: enrichedDetail, expiresAt: Date.now() + CACHE_TTL_DETAIL_MS });
      return enrichedDetail;
    }
  }

  // Fallback for Chittorgarh / InvestorGain / Historical pipeline entries
  if (matchedSummary) {
    const fallbackDetail: IpoDetailData = {
      ...matchedSummary,
      faceValue: null,
      tickSize: null,
      cutOffPrice: null,
      issueType: 'EQUITY',
      dailyStartTime: '10:00 AM IST',
      dailyEndTime: '05:00 PM IST',
      lastBidPlaceTime: null,
      t1ModStartDate: null,
      t1ModEndDate: null,
      t1ModStartTime: null,
      t1ModEndTime: null,
      isAllotmentAnnounced: false,
      subscriptionUpdatedAt: null,
      applicationDetails: null,
      aboutCompany: null,
      categories: [],
      subscriptionRates: [],
      financials: [],
      pros: [],
      cons: [],
      faqs: [],
      peerList: null,
      fetchedAt: new Date().toISOString(),
    };
    const enrichedFallback = await enrichIpoDetailFromWeb(fallbackDetail);
    detailCache.set(cleanId, { data: enrichedFallback, expiresAt: Date.now() + CACHE_TTL_DETAIL_MS });
    return enrichedFallback;
  }

  return null;
}
