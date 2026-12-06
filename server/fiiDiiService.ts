import type { FiiDiiDailyRecord, FiiDiiSnapshot } from '../src/shared/types';

const WEB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json,*/*;q=0.9',
};

const CACHE_TTL_MS = 120_000;
let cachedSnapshot: { snapshot: FiiDiiSnapshot; expiresAt: number } | null = null;

const MONTH_INDEX: Record<string, string> = {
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

function parseNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
  const cleaned = String(val).replace(/,/g, '').replace(/%/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '--' || cleaned.toUpperCase() === 'NA') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Number(num.toFixed(2)) : null;
}

function normalizeYmd(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  // DD-MMM-YYYY or DD MMM YYYY (e.g. 27-Nov-2026)
  const dmy = s.match(/^(\d{1,2})[\s/-]+([A-Za-z]+)[\s/-]+(\d{2,4})$/);
  if (dmy) {
    const mm = MONTH_INDEX[dmy[2].toLowerCase()];
    if (mm) {
      const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      return `${yr}-${mm}-${dmy[1].padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const numeric = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    const yyyy = numeric[3];
    const dd = a > 12 ? a : b > 12 ? b : a;
    const mm = a > 12 ? b : b > 12 ? a : b;
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  return null;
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

interface GrowwEntry {
  date: string;
  fiiGrossBuyCr: number | null;
  fiiGrossSellCr: number | null;
  fiiNetCr: number | null;
  diiGrossBuyCr: number | null;
  diiGrossSellCr: number | null;
  diiNetCr: number | null;
}

interface MoneycontrolEntry {
  date: string;
  fiiNetCr: number | null;
  diiNetCr: number | null;
  fiiIndexFuturesCr: number | null;
  fiiIndexOptionsCr: number | null;
  fiiStockFuturesCr: number | null;
  fiiStockOptionsCr: number | null;
  niftyClose: number | null;
  niftyChangePct: number | null;
  sensexClose: number | null;
  sensexChangePct: number | null;
}

async function fetchNextDataJson(url: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, { headers: WEB_HEADERS, signal: controller.signal });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (!match?.[1]) return null;
    const parsed = JSON.parse(match[1]) as { props?: { pageProps?: Record<string, unknown> } };
    return parsed?.props?.pageProps ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchGrowwFiiDii(): Promise<GrowwEntry[]> {
  const pageProps = await fetchNextDataJson('https://groww.in/fii-dii-data');
  if (!pageProps) return [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawList: any[] = Array.isArray((pageProps as any).initialData)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? (pageProps as any).initialData
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    : Array.isArray((pageProps as any).initialData?.data)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? (pageProps as any).initialData.data
    : [];

  const out: GrowwEntry[] = [];
  for (const row of rawList) {
    const ymd = normalizeYmd(row?.date);
    if (!ymd) continue;
    out.push({
      date: ymd,
      fiiGrossBuyCr: parseNum(row?.fii?.grossBuy),
      fiiGrossSellCr: parseNum(row?.fii?.grossSell),
      fiiNetCr: parseNum(row?.fii?.netBuySell),
      diiGrossBuyCr: parseNum(row?.dii?.grossBuy),
      diiGrossSellCr: parseNum(row?.dii?.grossSell),
      diiNetCr: parseNum(row?.dii?.netBuySell),
    });
  }
  return out;
}

async function fetchMoneycontrolFiiDii(): Promise<MoneycontrolEntry[]> {
  const pageProps = await fetchNextDataJson(
    'https://www.moneycontrol.com/stocks/marketstats/fii_dii_activity/index.php'
  );
  if (!pageProps) return [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawList: any[] = Array.isArray((pageProps as any)?.FiiDiiData?.fiiDiiData)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? (pageProps as any).FiiDiiData.fiiDiiData
    : [];

  const out: MoneycontrolEntry[] = [];
  for (const row of rawList) {
    const ymd = normalizeYmd(row?.date || row?.fDate);
    if (!ymd) continue;
    out.push({
      date: ymd,
      fiiNetCr: parseNum(row?.fiiCM),
      diiNetCr: parseNum(row?.diiCM),
      fiiIndexFuturesCr: parseNum(row?.fiiIdxFut),
      fiiIndexOptionsCr: parseNum(row?.fiiIdxOpt),
      fiiStockFuturesCr: parseNum(row?.fiiStkFut),
      fiiStockOptionsCr: parseNum(row?.fiiStkOpt),
      niftyClose: parseNum(row?.niftyClose),
      niftyChangePct: parseNum(row?.niftyChangePer),
      sensexClose: parseNum(row?.sensexClose),
      sensexChangePct: parseNum(row?.sensexChangePer),
    });
  }
  return out;
}

export async function getLiveFiiDiiData(forceRefresh = false): Promise<FiiDiiSnapshot> {
  if (!forceRefresh && cachedSnapshot && Date.now() < cachedSnapshot.expiresAt) {
    return cachedSnapshot.snapshot;
  }

  const [growwRows, mcRows] = await Promise.all([
    fetchGrowwFiiDii(),
    fetchMoneycontrolFiiDii(),
  ]);

  const byDate = new Map<string, FiiDiiDailyRecord>();

  for (const g of growwRows) {
    const fiiNet = g.fiiNetCr ?? 0;
    const diiNet = g.diiNetCr ?? 0;
    byDate.set(g.date, {
      date: g.date,
      displayDate: formatDisplayDate(g.date),
      fiiGrossBuyCr: g.fiiGrossBuyCr,
      fiiGrossSellCr: g.fiiGrossSellCr,
      fiiNetCr: fiiNet,
      diiGrossBuyCr: g.diiGrossBuyCr,
      diiGrossSellCr: g.diiGrossSellCr,
      diiNetCr: diiNet,
      combinedNetCr: Number((fiiNet + diiNet).toFixed(2)),
      fiiIndexFuturesCr: null,
      fiiIndexOptionsCr: null,
      fiiStockFuturesCr: null,
      fiiStockOptionsCr: null,
      niftyClose: null,
      niftyChangePct: null,
      sensexClose: null,
      sensexChangePct: null,
      sources: ['Groww FII/DII'],
    });
  }

  for (const mc of mcRows) {
    const existing = byDate.get(mc.date);
    if (!existing) {
      const fiiNet = mc.fiiNetCr ?? 0;
      const diiNet = mc.diiNetCr ?? 0;
      byDate.set(mc.date, {
        date: mc.date,
        displayDate: formatDisplayDate(mc.date),
        fiiGrossBuyCr: null,
        fiiGrossSellCr: null,
        fiiNetCr: fiiNet,
        diiGrossBuyCr: null,
        diiGrossSellCr: null,
        diiNetCr: diiNet,
        combinedNetCr: Number((fiiNet + diiNet).toFixed(2)),
        fiiIndexFuturesCr: mc.fiiIndexFuturesCr,
        fiiIndexOptionsCr: mc.fiiIndexOptionsCr,
        fiiStockFuturesCr: mc.fiiStockFuturesCr,
        fiiStockOptionsCr: mc.fiiStockOptionsCr,
        niftyClose: mc.niftyClose,
        niftyChangePct: mc.niftyChangePct,
        sensexClose: mc.sensexClose,
        sensexChangePct: mc.sensexChangePct,
        sources: ['Moneycontrol Cash & F&O'],
      });
    } else {
      const fiiNet = existing.fiiNetCr ?? mc.fiiNetCr ?? 0;
      const diiNet = existing.diiNetCr ?? mc.diiNetCr ?? 0;
      byDate.set(mc.date, {
        ...existing,
        fiiNetCr: fiiNet,
        diiNetCr: diiNet,
        combinedNetCr: Number((fiiNet + diiNet).toFixed(2)),
        fiiIndexFuturesCr: mc.fiiIndexFuturesCr ?? existing.fiiIndexFuturesCr,
        fiiIndexOptionsCr: mc.fiiIndexOptionsCr ?? existing.fiiIndexOptionsCr,
        fiiStockFuturesCr: mc.fiiStockFuturesCr ?? existing.fiiStockFuturesCr,
        fiiStockOptionsCr: mc.fiiStockOptionsCr ?? existing.fiiStockOptionsCr,
        niftyClose: mc.niftyClose ?? existing.niftyClose,
        niftyChangePct: mc.niftyChangePct ?? existing.niftyChangePct,
        sensexClose: mc.sensexClose ?? existing.sensexClose,
        sensexChangePct: mc.sensexChangePct ?? existing.sensexChangePct,
        sources: existing.sources.includes('Moneycontrol Cash & F&O')
          ? existing.sources
          : [...existing.sources, 'Moneycontrol Cash & F&O'],
      });
    }
  }

  const records = Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));

  const fiiNetTotalCr = Number(records.reduce((s, r) => s + r.fiiNetCr, 0).toFixed(2));
  const diiNetTotalCr = Number(records.reduce((s, r) => s + r.diiNetCr, 0).toFixed(2));
  const combinedNetTotalCr = Number((fiiNetTotalCr + diiNetTotalCr).toFixed(2));

  const sumNullable = (pick: (r: FiiDiiDailyRecord) => number | null) =>
    Number(
      records.reduce((s, r) => {
        const v = pick(r);
        return s + (v ?? 0);
      }, 0).toFixed(2)
    );

  const fiiPositiveDays = records.filter((r) => r.fiiNetCr > 0).length;
  const diiPositiveDays = records.filter((r) => r.diiNetCr > 0).length;

  let flowRegime: FiiDiiSnapshot['summary']['flowRegime'] = 'BROAD_OUTFLOW';
  if (fiiNetTotalCr >= 0 && diiNetTotalCr >= 0) flowRegime = 'DUAL_ACCUMULATION';
  else if (fiiNetTotalCr < 0 && diiNetTotalCr > Math.abs(fiiNetTotalCr) * 0.5) {
    flowRegime = 'DII_ABSORBING_FII_SELLING';
  } else if (fiiNetTotalCr >= 0 && diiNetTotalCr < 0) {
    flowRegime = 'FII_LED_RALLY';
  }

  const sources: string[] = [];
  if (growwRows.length > 0) sources.push('Groww Institutional Cash Flow');
  if (mcRows.length > 0) sources.push('Moneycontrol Cash + F&O Activity');

  const snapshot: FiiDiiSnapshot = {
    fetchedAt: new Date().toISOString(),
    sources: sources.length > 0 ? sources : ['Live FII/DII Feed Unavailable'],
    latestDate: records[0]?.date ?? null,
    summary: {
      fiiNetTotalCr,
      diiNetTotalCr,
      combinedNetTotalCr,
      fiiGrossBuyTotalCr: sumNullable((r) => r.fiiGrossBuyCr),
      fiiGrossSellTotalCr: sumNullable((r) => r.fiiGrossSellCr),
      diiGrossBuyTotalCr: sumNullable((r) => r.diiGrossBuyCr),
      diiGrossSellTotalCr: sumNullable((r) => r.diiGrossSellCr),
      fiiIndexFuturesTotalCr: sumNullable((r) => r.fiiIndexFuturesCr),
      fiiIndexOptionsTotalCr: sumNullable((r) => r.fiiIndexOptionsCr),
      fiiStockFuturesTotalCr: sumNullable((r) => r.fiiStockFuturesCr),
      fiiStockOptionsTotalCr: sumNullable((r) => r.fiiStockOptionsCr),
      fiiPositiveDays,
      diiPositiveDays,
      totalDays: records.length,
      flowRegime,
    },
    records,
  };

  if (records.length > 0) {
    cachedSnapshot = { snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
  }
  return snapshot;
}
