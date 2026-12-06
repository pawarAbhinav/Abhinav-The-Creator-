import type {
  IpoApplicationStats,
  IpoCompanyContact,
  IpoDetailData,
  IpoFinancialSeries,
  IpoFinancialStatementRow,
  IpoLeadManagerDetail,
  IpoLotSizeTier,
  IpoPeerComparisonItem,
  IpoRegistrarDetails,
  IpoReservationRow,
  IpoShareholdingBreakdown,
  IpoSubscriptionTier,
  IpoValuationMetrics,
} from '../src/shared/types';

const WEB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json,text/html,application/xhtml+xml,*/*;q=0.9',
};

function decodeEntities(input?: string | null): string {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&minus;|&ndash;|&mdash;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&rupee;/gi, '₹');
}

function stripTags(input?: string | null): string {
  if (!input) return '';
  return decodeEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function unescapeNextRscHtml(html: string): string {
  return html
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\u0026/gi, '&')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\\n/g, '\n');
}

// Preserve JSON string escape sequences (\n, \r, \t) so JSON.parse succeeds on Next.js RSC payloads
function unescapeNextRscJson(html: string): string {
  return html
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\u0026/gi, '&')
    .replace(/\\"/g, '"');
}

function parseNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = stripTags(String(raw))
    .replace(/₹|Rs\.?|INR|Cr\.?|%|\s+/gi, '')
    .replace(/,/g, '')
    .trim();
  if (!s || s === '-' || s === '--' || /^n\/?a$/i.test(s) || /^-ve$/i.test(s) || /nil/i.test(s)) {
    return null;
  }
  const paren = s.match(/^\(([-+]?\d+(?:\.\d+)?)\)$/);
  if (paren) {
    const n = Number(paren[1]);
    return Number.isFinite(n) ? -Math.abs(n) : null;
  }
  const m = s.match(/^[-+]?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function parseFirstNumInText(raw?: string | null): number | null {
  if (!raw) return null;
  const s = stripTags(raw).replace(/,/g, '');
  const m = s.match(/[-+]?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

async function fetchText(url: string, timeoutMs = 5500, referer?: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: referer ? { ...WEB_HEADERS, Referer: referer } : WEB_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 4500, referer?: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: referer ? { ...WEB_HEADERS, Referer: referer } : WEB_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractBalancedJsonAfter(text: string, key: string): unknown | null {
  const token = `"${key}":`;
  const idx = text.indexOf(token);
  if (idx < 0) return null;
  let start = idx + token.length;
  while (start < text.length && text[start] === ' ') start++;
  if (text[start] !== '{' && text[start] !== '[') return null;

  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = start;
  const limit = Math.min(text.length, start + 140_000);
  for (let i = start; i < limit; i++) {
    const ch = text[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
  }
  if (end <= start) return null;
  const rawCandidate = text
    .slice(start, end)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]+/g, ' ');
  try {
    return JSON.parse(rawCandidate);
  } catch {
    return null;
  }
}

function extractHtmlTables(html: string): string[][][] {
  const tables: string[][][] = [];
  const tableMatches = html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi);
  for (const tm of tableMatches) {
    const rows: string[][] = [];
    const trMatches = tm[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const tr of trMatches) {
      const cells: string[] = [];
      const tdMatches = tr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi);
      for (const td of tdMatches) {
        cells.push(stripTags(td[1]));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) tables.push(rows);
  }
  return tables;
}

function parsePromoterNames(raw?: string | null): string[] {
  if (!raw) return [];
  const cleaned = String(raw).split(/["}\][]/)[0] || '';
  const txt = stripTags(cleaned)
    .replace(/^Company Promoters?:\s*/i, '')
    .replace(/^Promoters?:\s*/i, '')
    .replace(/\.+$/, '')
    .trim();
  if (!txt) return [];
  return txt
    .split(/\s*,\s*|\s+and\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 120);
}

function extractStrengthBulletsFromHtml(html: string): string[] {
  const bullets: string[] = [];
  const blockMatch = html.match(
    /(?:Competitive\s+Strengths?|Strengths?)\s*:?\s*(?:<\/strong>|<\/h[2-5]>)?\s*(?:<\/p>)?\s*<ul[^>]*>([\s\S]*?)<\/ul>/i
  );
  if (blockMatch?.[1]) {
    for (const li of blockMatch[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const txt = stripTags(li[1]);
      if (txt.length > 10) bullets.push(txt);
    }
  }
  return bullets;
}

function extractRiskBulletsFromHtml(html: string): string[] {
  const bullets: string[] = [];
  const blockMatch = html.match(
    /(?:Key\s+Risks?|Risk\s+Factors?|Weakness(?:es)?|Concerns?)\s*:?\s*(?:<\/strong>|<\/h[2-5]>)?\s*(?:<\/p>)?\s*<ul[^>]*>([\s\S]*?)<\/ul>/i
  );
  if (blockMatch?.[1]) {
    for (const li of blockMatch[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const txt = stripTags(li[1]);
      if (txt.length > 10) bullets.push(txt);
    }
  }
  return bullets;
}

interface ParsedWebSource {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ipoData: Record<string, any> | null;
  leadManagersList: IpoLeadManagerDetail[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  biddingDetails: Record<string, any> | null;
  lotSizeDetails: IpoLotSizeTier[];
  reservationBreakdown: IpoReservationRow[];
  financialPeriods: string[];
  financialStatements: IpoFinancialStatementRow[];
  valuations: Partial<IpoValuationMetrics>;
  shareholding: Partial<IpoShareholdingBreakdown>;
  promoters: string[];
  issueObjects: Array<{ object: string; amountCr: number | null }>;
  peersComparison: IpoPeerComparisonItem[];
  tableAppStats: {
    retailApps: number | null;
    shniApps: number | null;
    bhniApps: number | null;
    hniApps: number | null;
    totalApps: number | null;
  };
  strengths: string[];
  risks: string[];
  registrarCard: Partial<IpoRegistrarDetails>;
  companyCard: Partial<IpoCompanyContact>;
  leadManagersHtmlNames: string[];
}

function parseRegistrarHtmlCard(html: string): Partial<IpoRegistrarDetails> {
  const pos = html.search(/<h[23][^>]*>[\s\S]{0,60}?IPO[\s\S]{0,40}?Registrar[\s\S]{0,20}?<\/h[23]>/i);
  if (pos < 0) return {};
  const snippet = html.slice(pos, pos + 2000);
  const nameMatch =
    snippet.match(/class="registrar-name"[^>]*>([\s\S]*?)<\/a>/i) ||
    snippet.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i) ||
    snippet.match(/<a[^>]*title="[^"]*Review"[^>]*>([\s\S]*?)<\/a>/i);
  const phoneMatch =
    snippet.match(/fa-phone[^>]*><\/i>\s*(?:<span[^>]*>)?([^<]{6,60})<\/span>/i) ||
    snippet.match(/([+\d][\d\s()/-]{6,24}\d)/);
  const emailMatch = snippet.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const webMatch =
    snippet.match(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*class="registrar-website"/i) ||
    snippet.match(/<a[^>]*class="registrar-website"[^>]*href="(https?:\/\/[^"]+)"/i) ||
    snippet.match(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>[\s\S]{0,80}?(?:Visit\s+Website|Allotment|Check)/i);

  return {
    name: nameMatch ? stripTags(nameMatch[1]) : null,
    phone: phoneMatch ? stripTags(phoneMatch[1]) : null,
    email: emailMatch ? emailMatch[1].trim() : null,
    website: webMatch ? webMatch[1].trim() : null,
  };
}

function parseCompanyContactHtmlCard(html: string): Partial<IpoCompanyContact> {
  const pos = html.search(/<h[23][^>]*>[\s\S]{0,60}?Contact Details[\s\S]{0,20}?<\/h[23]>/i);
  if (pos < 0) return {};
  const snippet = html.slice(pos, pos + 2400);
  const cardEnd = snippet.indexOf('<ul');
  const headerSlice = cardEnd > 0 ? snippet.slice(0, cardEnd) : snippet.slice(0, 900);
  const nameMatch = headerSlice.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);

  // Extract address lines between </strong> and <ul class="registrar-info
  let address: string | null = null;
  if (nameMatch?.index !== undefined) {
    const afterStrong = headerSlice.slice(nameMatch.index + nameMatch[0].length);
    const lines = afterStrong
      .replace(/<\/div>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .split('\n')
      .map((l) => stripTags(l))
      .filter((l) => l.length > 2 && !/^contact details$/i.test(l));
    if (lines.length > 0) {
      address = Array.from(new Set(lines))
        .join(', ')
        .replace(/,\s*,/g, ', ')
        .trim();
    }
  }

  const emailMatch = snippet.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const webMatch =
    snippet.match(/<a[^>]*class="registrar-website"[^>]*href="(https?:\/\/[^"]+)"/i) ||
    snippet.match(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>[\s\S]{0,80}?Visit\s+Website/i);
  const phoneMatch =
    snippet.match(/fa-phone[^>]*><\/i>\s*(?:<span[^>]*>)?([^<]{6,60})<\/span>/i) ||
    snippet.match(/(?:Phone\s*:?\s*)([+\d][\d\s()/-]{6,24}\d)/i);

  return {
    name: nameMatch ? stripTags(nameMatch[1]) : undefined,
    address,
    email: emailMatch ? emailMatch[1].trim() : null,
    website: webMatch ? webMatch[1].trim() : null,
    phone: phoneMatch ? stripTags(phoneMatch[1]) : null,
  };
}

function parsePeriodDateWeight(label: string): number {
  const m = label.match(/(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})/);
  if (!m) {
    const fy = label.match(/(20\d{2})/);
    return fy ? Number(fy[1]) * 10000 : 0;
  }
  const months: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };
  const mm = months[m[2].slice(0, 3).toLowerCase()] || 1;
  return Number(m[3]) * 10000 + mm * 100 + Number(m[1]);
}

function parseChittorgarhOrIgHtml(rawHtml: string): ParsedWebSource {
  const unescJson = unescapeNextRscJson(rawHtml);
  const unesc = unescapeNextRscHtml(rawHtml);

  const ipoDataRaw = extractBalancedJsonAfter(unescJson, 'ipoData');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ipoData: Record<string, any> | null = Array.isArray(ipoDataRaw)
    ? (ipoDataRaw[0] ?? null)
    : ipoDataRaw && typeof ipoDataRaw === 'object'
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (ipoDataRaw as Record<string, any>)
    : null;

  const lmRaw = extractBalancedJsonAfter(unescJson, 'ipoLeadManagersList');
  const leadManagersList: IpoLeadManagerDetail[] = Array.isArray(lmRaw)
    ? lmRaw
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((lm: any) => ({
          name: stripTags(String(lm.comp_name || lm.name || '')),
          phone: lm.phone ? String(lm.phone).trim() : null,
          email: lm.email ? String(lm.email).trim() : null,
          website: lm.website ? String(lm.website).trim() : null,
          address: lm.address ? stripTags(String(lm.address)) : null,
        }))
        .filter((x) => x.name.length > 0)
    : [];

  const biddingRaw = extractBalancedJsonAfter(unescJson, 'ipoBiddingDetails');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const biddingDetails: Record<string, any> | null =
    Array.isArray(biddingRaw) && biddingRaw.length > 0 ? biddingRaw[0] : null;

  // Parse HTML tables from decoded HTML (includes RSC chunks!)
  const tables = extractHtmlTables(unesc);

  const lotSizeDetails: IpoLotSizeTier[] = [];
  const reservationBreakdown: IpoReservationRow[] = [];
  let financialPeriods: string[] = [];
  let financialStatements: IpoFinancialStatementRow[] = [];
  let bestFinancialScore = -1;
  const valuations: Partial<IpoValuationMetrics> = {};
  const shareholding: Partial<IpoShareholdingBreakdown> = {};
  const issueObjects: Array<{ object: string; amountCr: number | null }> = [];
  const peersComparison: IpoPeerComparisonItem[] = [];
  const tableAppStats = {
    retailApps: null as number | null,
    shniApps: null as number | null,
    bhniApps: null as number | null,
    hniApps: null as number | null,
    totalApps: null as number | null,
  };

  for (const rows of tables) {
    const header = rows[0]?.map((c) => c.toLowerCase()) || [];
    const headerJoined = header.join(' ');

    // 1. Lot Size Table: [Application, Lots, Shares, Amount]
    if (
      lotSizeDetails.length === 0 &&
      header.includes('lots') &&
      header.includes('shares') &&
      header.some((h) => h.includes('amount'))
    ) {
      for (const r of rows.slice(1)) {
        if (!r[0]) continue;
        lotSizeDetails.push({
          category: r[0],
          lots: parseNum(r[1]),
          shares: parseNum(r[2]),
          amountINR: parseNum(r[3]),
        });
      }
      continue;
    }

    // 2. Investor Reservation Table: [Investor Category, Shares, % ...]
    if (
      reservationBreakdown.length === 0 &&
      headerJoined.includes('investor category') &&
      headerJoined.includes('shares')
    ) {
      const hasMaxAllot = header.some((h) => h.includes('max allottee'));
      const hasNetPct = header.some((h) => h.includes('net'));
      const hasTotalPct = header.some((h) => h.includes('total'));
      for (const r of rows.slice(1)) {
        if (!r[0]) continue;
        const rawCat = r[0].replace(/^-\s*/, '').trim();
        const shares = parseNum(r[1]);
        let pctOfNetIssue: string | null = null;
        let pctOfTotalIssue: string | null = null;
        let maxAllottees: number | null = null;

        if (hasNetPct && hasTotalPct) {
          pctOfNetIssue = r[2] || null;
          pctOfTotalIssue = r[3] || null;
          if (hasMaxAllot) maxAllottees = parseNum(r[4]);
        } else if (hasTotalPct && hasMaxAllot) {
          pctOfTotalIssue = r[2] || null;
          maxAllottees = parseNum(r[3]);
        } else {
          pctOfNetIssue = r[1]?.includes('%') ? r[1] : r[2] || null;
          if (hasMaxAllot) maxAllottees = parseNum(r[r.length - 1]);
        }

        reservationBreakdown.push({
          category: rawCat,
          shares,
          pctOfNetIssue,
          pctOfTotalIssue,
          maxAllottees,
        });
      }
      continue;
    }

    // 3. Financial Statement Table: [Period Ended, ...] — always pick the table with the latest periods & most columns
    if (
      headerJoined.includes('period ended') &&
      rows.some((r) => /assets|total income|profit after tax|net worth|borrowing/i.test(r[0] || ''))
    ) {
      const periods = rows[0].slice(1).filter(Boolean);
      if (periods.length > 0) {
        const maxDate = Math.max(...periods.map(parsePeriodDateWeight));
        const score = maxDate * 10 + periods.length;
        if (score > bestFinancialScore) {
          bestFinancialScore = score;
          financialPeriods = periods;
          const nextRows: IpoFinancialStatementRow[] = [];
          for (const r of rows.slice(1)) {
            const metric = (r[0] || '').trim();
            if (!metric || /amount in/i.test(metric)) continue;
            const values: Record<string, number | null> = {};
            periods.forEach((p, idx) => {
              values[p] = parseNum(r[idx + 1]);
            });
            nextRows.push({ metric, values });
          }
          financialStatements = nextRows;
        }
      }
      continue;
    }

    // 3b. Subscription / Total Applications Table: [Category, Subscription (x), Shares Offered, Shares bid for, Total Applications]
    if (
      headerJoined.includes('total applications') &&
      headerJoined.includes('subscription')
    ) {
      const appIdx = header.findIndex((h) => h.includes('total applications'));
      if (appIdx >= 0) {
        for (const r of rows.slice(1)) {
          const cat = (r[0] || '').toLowerCase();
          const apps = parseNum(r[appIdx]);
          if (apps === null) continue;
          if (/retail|individual/i.test(cat)) tableAppStats.retailApps = tableAppStats.retailApps ?? apps;
          else if (/s-?nii|small/i.test(cat)) tableAppStats.shniApps = tableAppStats.shniApps ?? apps;
          else if (/b-?nii|big/i.test(cat)) tableAppStats.bhniApps = tableAppStats.bhniApps ?? apps;
          else if (/nii|hni/i.test(cat)) tableAppStats.hniApps = tableAppStats.hniApps ?? apps;
          else if (/^total/i.test(cat)) tableAppStats.totalApps = tableAppStats.totalApps ?? apps;
        }
      }
      continue;
    }

    // 3c. Chittorgarh Peers Valuation Comparison Table: [Company Name, EPS (Basic), ..., P/E (x), RoNW (%), P/BV Ratio, ...]
    if (
      peersComparison.length === 0 &&
      header[0]?.includes('company name') &&
      (headerJoined.includes('p/e') || headerJoined.includes('ronw') || headerJoined.includes('p/bv'))
    ) {
      const peIdx = header.findIndex((h) => h.includes('p/e'));
      const pbIdx = header.findIndex((h) => h.includes('p/bv') || h.includes('p/b'));
      const ronwIdx = header.findIndex((h) => h.includes('ronw'));
      const navIdx = header.findIndex((h) => h.includes('nav'));
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const nm = (r[0] || '').trim();
        if (!nm) continue;
        peersComparison.push({
          companyName: nm,
          symbol: null,
          revenueCr: null,
          marketCapCr: null,
          peRatio: peIdx >= 0 ? parseNum(r[peIdx]) : null,
          pbRatio: pbIdx >= 0 ? parseNum(r[pbIdx]) : null,
          ronwPct: ronwIdx >= 0 ? parseNum(r[ronwIdx]) : null,
          roePct: null,
          navINR: navIdx >= 0 ? parseNum(r[navIdx]) : null,
          isTargetCompany: i === 1,
        });
      }
      continue;
    }

    // 4. KPI Table: [KPI, <date1>, <date2>]
    if (header[0] === 'kpi' && rows.some((r) => /roe|roce|debt\/?equity|ronw|pat margin/i.test(r[0] || ''))) {
      valuations.periodLabel = valuations.periodLabel || rows[0][2] || rows[0][1] || null;
      // Prefer full FY column (usually col 2 if col 1 is interim quarter like Jun 30 / Sep 30, or pick first non-null)
      for (const r of rows.slice(1)) {
        const label = (r[0] || '').toLowerCase();
        // Prefer Annual FY column (index 2) if present and non-null, else index 1
        const val = parseNum(r[2]) ?? parseNum(r[1]);
        if (val === null) continue;
        if (label === 'roe') valuations.roePct = valuations.roePct ?? val;
        else if (label === 'roce') valuations.rocePct = valuations.rocePct ?? val;
        else if (label.includes('debt') && label.includes('equity')) {
          valuations.debtEquity = valuations.debtEquity ?? val;
        } else if (label === 'ronw') valuations.ronwPct = valuations.ronwPct ?? val;
        else if (label.includes('pat margin')) valuations.patMarginPct = valuations.patMarginPct ?? val;
        else if (label.includes('ebitda margin')) valuations.ebitdaMarginPct = valuations.ebitdaMarginPct ?? val;
        else if (label === 'nav') valuations.navINR = valuations.navINR ?? val;
        else if (label.includes('p/b') || label.includes('price to book')) {
          valuations.priceToBook = valuations.priceToBook ?? val;
        }
      }
      continue;
    }

    // 5. Valuation Metric Table: [Valuation Metric / Metric, Pre IPO, Post IPO]
    if (
      (header[0]?.includes('valuation metric') || header[0] === 'metric') &&
      headerJoined.includes('pre ipo')
    ) {
      for (const r of rows.slice(1)) {
        const label = (r[0] || '').toLowerCase();
        const preVal = parseNum(r[1]);
        const postVal = parseNum(r[2]);
        if (label.includes('eps')) {
          valuations.epsPre = valuations.epsPre ?? preVal;
          valuations.epsPost = valuations.epsPost ?? postVal;
        } else if (label.includes('p/e')) {
          valuations.pePre = valuations.pePre ?? preVal;
          valuations.pePost = valuations.pePost ?? postVal;
        } else if (label.includes('market cap')) {
          valuations.marketCapPreCr = valuations.marketCapPreCr ?? preVal;
          valuations.marketCapPostCr = valuations.marketCapPostCr ?? postVal;
        } else if (label.includes('promoter holding')) {
          shareholding.preIssuePromoterPct = shareholding.preIssuePromoterPct ?? preVal;
          shareholding.postIssuePromoterPct = shareholding.postIssuePromoterPct ?? postVal;
        }
      }
      continue;
    }

    // 6. Shareholding Structure Table: [Category, Pre IPO, Post IPO]
    if (
      header[0] === 'category' &&
      headerJoined.includes('pre ipo') &&
      rows.some((r) => /promoter/i.test(r[0] || ''))
    ) {
      for (const r of rows.slice(1)) {
        const cat = (r[0] || '').toLowerCase();
        const pre = parseNum(r[1]);
        const post = parseNum(r[2]);
        if (cat.includes('promoter')) {
          shareholding.preIssuePromoterPct = shareholding.preIssuePromoterPct ?? pre;
          shareholding.postIssuePromoterPct = shareholding.postIssuePromoterPct ?? post;
        } else if (cat.includes('public')) {
          shareholding.preIssuePublicPct = shareholding.preIssuePublicPct ?? pre;
          shareholding.postIssuePublicPct = shareholding.postIssuePublicPct ?? post;
        }
      }
      continue;
    }

    // 7. Shareholding Pre/Post counts inside Issue Details table
    if (rows.some((r) => /share holding pre issue/i.test(r[0] || ''))) {
      for (const r of rows) {
        const k = (r[0] || '').toLowerCase();
        if (k.includes('share holding pre issue')) {
          shareholding.preIssueShares = shareholding.preIssueShares ?? parseFirstNumInText(r[1]);
        } else if (k.includes('share holding post issue')) {
          shareholding.postIssueShares = shareholding.postIssueShares ?? parseFirstNumInText(r[1]);
        }
      }
    }

    // 8. Issue Objects
    if (
      issueObjects.length === 0 &&
      headerJoined.includes('issue objects') &&
      rows.length >= 2
    ) {
      for (const r of rows.slice(1)) {
        const obj = (r[1] || r[0] || '').trim();
        if (!obj || /^total$/i.test(obj)) continue;
        issueObjects.push({
          object: obj,
          amountCr: parseNum(r[2] ?? r[1]),
        });
      }
    }
  }

  // Extract Promoters text from HTML if not in ipoData
  let promoters: string[] = [];
  if (ipoData?.promoters) {
    promoters = parsePromoterNames(String(ipoData.promoters));
  }
  if (promoters.length === 0) {
    const promMatch = unesc.match(/(?:Company\s+)?Promoters?\s*:\s*<\/strong>\s*([^<\n]+)/i) ||
      unesc.match(/Company\s+Promoters?\s*:\s*([^<\n.]{3,400})/i);
    if (promMatch?.[1]) promoters = parsePromoterNames(promMatch[1]);
  }

  // Extract Lead Manager names from HTML section if ipoLeadManagersList missing
  const leadManagersHtmlNames: string[] = [];
  const lmPos = unesc.search(/<h[23][^>]*>[^<]*IPO Lead Manager[^<]*<\/h[23]>/i);
  if (lmPos >= 0) {
    const snippet = unesc.slice(lmPos, lmPos + 1600);
    for (const m of snippet.matchAll(/<a[^>]*title="[^"]*Lead Manager[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const nm = stripTags(m[1]);
      if (nm && !/lead manager/i.test(nm) && !leadManagersHtmlNames.includes(nm)) {
        leadManagersHtmlNames.push(nm);
      }
    }
  }

  return {
    ipoData,
    leadManagersList,
    biddingDetails,
    lotSizeDetails,
    reservationBreakdown,
    financialPeriods,
    financialStatements,
    valuations,
    shareholding,
    promoters,
    issueObjects,
    peersComparison,
    tableAppStats,
    strengths: extractStrengthBulletsFromHtml(unesc),
    risks: extractRiskBulletsFromHtml(unesc),
    registrarCard: parseRegistrarHtmlCard(unesc),
    companyCard: parseCompanyContactHtmlCard(unesc),
    leadManagersHtmlNames,
  };
}

interface IpoCentralParsed {
  peers: IpoPeerComparisonItem[];
  financialPeriods: string[];
  financialStatements: IpoFinancialStatementRow[];
  valuations: Partial<IpoValuationMetrics>;
  strengths: string[];
  risks: string[];
}

async function fetchIpoCentralArticleDetails(companyName: string): Promise<IpoCentralParsed | null> {
  const cleanQuery = companyName
    .replace(/\b(?:Limited|Ltd\.?|India|Private|Pvt\.?|IPO)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanQuery || cleanQuery.length < 3) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const posts = await fetchJson<any[]>(
    `https://ipocentral.in/wp-json/wp/v2/posts?search=${encodeURIComponent(cleanQuery)}&per_page=3`,
    4500
  );
  if (!Array.isArray(posts) || posts.length === 0) return null;

  const normTarget = cleanQuery.toLowerCase().replace(/[^a-z0-9]/g, '');
  const matchedPost = posts.find((p) => {
    const title = stripTags(p?.title?.rendered || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    return title.includes(normTarget.slice(0, Math.min(8, normTarget.length)));
  });
  if (!matchedPost) return null;

  const html = String(matchedPost?.content?.rendered || '');
  if (!html) return null;

  const tables = extractHtmlTables(html);
  const peers: IpoPeerComparisonItem[] = [];
  let financialPeriods: string[] = [];
  const financialStatements: IpoFinancialStatementRow[] = [];
  const valuations: Partial<IpoValuationMetrics> = {};

  for (const rows of tables) {
    const header = rows[0]?.map((c) => c.toLowerCase()) || [];
    const headerJoined = header.join(' ');

    // Peer comparison table
    if (
      peers.length === 0 &&
      header[0]?.includes('company') &&
      (headerJoined.includes('p/e') || headerJoined.includes('p/b') || headerJoined.includes('ronw'))
    ) {
      const revIdx = header.findIndex((h) => h.includes('revenue') || h.includes('income'));
      const peIdx = header.findIndex((h) => h.includes('p/e'));
      const pbIdx = header.findIndex((h) => h.includes('p/b'));
      const ronwIdx = header.findIndex((h) => h.includes('ronw'));
      const roeIdx = header.findIndex((h) => h === 'roe' || h.includes('roe (%)'));
      const navIdx = header.findIndex((h) => h.includes('nav'));
      const mcapIdx = header.findIndex((h) => h.includes('market cap'));

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const name = (r[0] || '').trim();
        if (!name || /industry/i.test(name)) continue;
        peers.push({
          companyName: name,
          symbol: null,
          revenueCr: revIdx >= 0 ? parseNum(r[revIdx]) : null,
          marketCapCr: mcapIdx >= 0 ? parseNum(r[mcapIdx]) : null,
          peRatio: peIdx >= 0 ? parseNum(r[peIdx]) : null,
          pbRatio: pbIdx >= 0 ? parseNum(r[pbIdx]) : null,
          ronwPct: ronwIdx >= 0 ? parseNum(r[ronwIdx]) : null,
          roePct: roeIdx >= 0 ? parseNum(r[roeIdx]) : null,
          navINR: navIdx >= 0 ? parseNum(r[navIdx]) : null,
          isTargetCompany: i === 1 && name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(normTarget.slice(0, 6)),
        });
      }
      continue;
    }

    // Valuations & Margins table
    if (
      rows.some((r) => /ronw|roce|roe|debt\/?equity|pat margin|nav/i.test(r[0] || '')) &&
      header.some((h) => /fy\s*20\d{2}/i.test(h))
    ) {
      for (const r of rows.slice(1)) {
        const label = (r[0] || '').toLowerCase();
        const latestVal = parseNum(r[r.length - 1]) ?? parseNum(r[r.length - 2]);
        if (latestVal === null) continue;
        if (label.includes('ronw')) valuations.ronwPct = valuations.ronwPct ?? latestVal;
        else if (label.includes('roce')) valuations.rocePct = valuations.rocePct ?? latestVal;
        else if (label.includes('roe')) valuations.roePct = valuations.roePct ?? latestVal;
        else if (label.includes('debt')) valuations.debtEquity = valuations.debtEquity ?? latestVal;
        else if (label.includes('nav')) valuations.navINR = valuations.navINR ?? latestVal;
        else if (label.includes('ebitda')) valuations.ebitdaMarginPct = valuations.ebitdaMarginPct ?? latestVal;
      }
      continue;
    }

    // Financial performance table
    if (
      financialStatements.length === 0 &&
      header.some((h) => /fy\s*20\d{2}/i.test(h)) &&
      rows.some((r) => /revenue|net income|profit/i.test(r[0] || ''))
    ) {
      const periods = rows[0].slice(1).filter(Boolean);
      financialPeriods = periods;
      for (const r of rows.slice(1)) {
        const metric = (r[0] || '').trim();
        if (!metric) continue;
        const values: Record<string, number | null> = {};
        periods.forEach((p, idx) => {
          values[p] = parseNum(r[idx + 1]);
        });
        financialStatements.push({ metric, values });
      }
    }
  }

  return {
    peers,
    financialPeriods,
    financialStatements,
    valuations,
    strengths: extractStrengthBulletsFromHtml(html),
    risks: extractRiskBulletsFromHtml(html),
  };
}

interface GrowwStockFundamentals {
  peRatio: number | null;
  pbRatio: number | null;
  marketCapCr: number | null;
  roePct: number | null;
  debtEquity: number | null;
  bookValueINR: number | null;
  epsINR: number | null;
  symbol: string | null;
  promoterPct: number | null;
  publicPct: number | null;
  peers: IpoPeerComparisonItem[];
}

async function fetchGrowwStockAndPeers(
  query: string,
  includeTargetStats: boolean
): Promise<GrowwStockFundamentals | null> {
  const cleanQ = query
    .replace(/\b(?:Limited|Ltd\.?|Private|Pvt\.?)\b/gi, '')
    .replace(/[().,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanQ) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const searchJson = await fetchJson<{ data?: { content?: any[] } }>(
    `https://groww.in/v1/api/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(
      cleanQ
    )}&size=5&web=true`,
    3500
  );
  const hit = searchJson?.data?.content?.find(
    (x) => x?.entity_type === 'Stocks' && x?.search_id
  );
  if (!hit?.search_id) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const compJson = await fetchJson<Record<string, any>>(
    `https://groww.in/v1/api/stocks_data/v1/company/search_id/${encodeURIComponent(
      String(hit.search_id)
    )}?page=0&size=10`,
    3500
  );
  if (!compJson) return null;

  const fundArr = Array.isArray(compJson.fundamentals) ? compJson.fundamentals : [];
  const findFund = (needle: string): number | null => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const item = fundArr.find((f: any) =>
      String(f?.name || '').toLowerCase().includes(needle.toLowerCase())
    );
    return item ? parseNum(item.value) : null;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const similarPeers: any[] = Array.isArray(compJson.similarAssets?.peerList)
    ? compJson.similarAssets.peerList
    : [];

  const peers: IpoPeerComparisonItem[] = similarPeers.slice(0, 6).map((p) => ({
    companyName: String(
      p?.companyHeader?.displayName || p?.companyHeader?.shortName || p?.companyHeader?.nseScriptCode || 'Peer'
    ),
    symbol: p?.companyHeader?.nseScriptCode ? String(p.companyHeader.nseScriptCode) : null,
    revenueCr: null,
    marketCapCr: parseNum(p?.marketCap),
    peRatio: parseNum(p?.peRatio),
    pbRatio: parseNum(p?.pbRatio),
    ronwPct: null,
    roePct: null,
    navINR: null,
    isTargetCompany: false,
  }));

  // Latest shareholding quarter if listed
  let promoterPct: number | null = null;
  let publicPct: number | null = null;
  const shMap = compJson.shareholdingPatternV2?.data;
  if (shMap && typeof shMap === 'object') {
    const keys = Object.keys(shMap);
    if (keys.length > 0) {
      const latest = shMap[keys[0]];
      if (latest && typeof latest === 'object') {
        promoterPct = parseNum(latest.promoters);
        const fii = parseNum(latest.fii) ?? 0;
        const dii = parseNum(latest.dii) ?? 0;
        const pub = parseNum(latest.public) ?? 0;
        publicPct = Number((fii + dii + pub).toFixed(2)) || null;
      }
    }
  }

  return {
    peRatio: includeTargetStats ? findFund('p/e ratio') : null,
    pbRatio: includeTargetStats ? findFund('p/b ratio') : null,
    marketCapCr: includeTargetStats ? findFund('market cap') : null,
    roePct: includeTargetStats ? findFund('roe') : null,
    debtEquity: includeTargetStats ? findFund('debt to equity') : null,
    bookValueINR: includeTargetStats ? findFund('book value') : null,
    epsINR: includeTargetStats ? findFund('eps') : null,
    symbol: compJson.header?.nseScriptCode ? String(compJson.header.nseScriptCode) : null,
    promoterPct,
    publicPct,
    peers,
  };
}

export async function enrichIpoDetailFromWeb(
  base: IpoDetailData
): Promise<IpoDetailData> {
  // Derive Chittorgarh & InvestorGain candidate URLs
  const chUrl = base.chittorgarhUrl || null;
  const igUrl = base.investorgainUrl
    ? base.investorgainUrl.replace('/gmp/', '/ipo/')
    : null;

  const [chHtml, igHtml, icParsed] = await Promise.all([
    chUrl ? fetchText(chUrl, 5500, 'https://www.chittorgarh.com/') : Promise.resolve(null),
    igUrl ? fetchText(igUrl, 5500, 'https://www.investorgain.com/') : Promise.resolve(null),
    fetchIpoCentralArticleDetails(base.companyName),
  ]);

  let parsedCh = chHtml ? parseChittorgarhOrIgHtml(chHtml) : null;
  const parsedIg = igHtml ? parseChittorgarhOrIgHtml(igHtml) : null;

  // If we did not have chUrl upfront, extract Chittorgarh cor_id + urlrewrite_folder_name from InvestorGain
  let resolvedChUrl = chUrl;
  const igCorId =
    parsedIg?.ipoData?.cor_id ||
    igHtml?.match(/cor_id\\?":\s*(\d+)/)?.[1] ||
    null;
  const igSlug =
    parsedIg?.ipoData?.urlrewrite_folder_name ||
    igHtml?.match(/urlrewrite_folder_name\\?":\\?"([^"\\]+)/)?.[1] ||
    null;
  if (!parsedCh && igCorId && igSlug) {
    resolvedChUrl = `https://www.chittorgarh.com/ipo/${igSlug}/${igCorId}/`;
    const discoveredChHtml = await fetchText(resolvedChUrl, 5000, 'https://www.chittorgarh.com/');
    if (discoveredChHtml) {
      parsedCh = parseChittorgarhOrIgHtml(discoveredChHtml);
    }
  }

  // Merge primary Chittorgarh + InvestorGain objects
  const primary = parsedCh ?? parsedIg;
  const secondary = parsedCh ? parsedIg : null;
  const d = { ...(secondary?.ipoData || {}), ...(primary?.ipoData || {}) };

  const refPrice = base.issuePrice ?? base.maxPrice ?? base.minPrice ?? parseNum(d.issue_price_upper) ?? null;

  // 1. Listing Groups (NSE / BSE)
  const exchangesArr =
    base.exchanges.length > 0
      ? base.exchanges
      : d.ipo_listing_at
      ? String(d.ipo_listing_at)
          .split(/[,/&]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : base.boardType === 'SME'
      ? ['NSE SME']
      : ['NSE', 'BSE'];

  const nseGroup =
    (d.nse_listing_in_group ? String(d.nse_listing_in_group).trim() : null) ||
    (exchangesArr.some((x) => /nse/i.test(x))
      ? base.boardType === 'SME'
        ? 'NSE Emerge (SME)'
        : 'NSE Mainboard (EQ)'
      : null);

  const bseGroup =
    (d.bse_listing_in_group ? String(d.bse_listing_in_group).trim() : null) ||
    (exchangesArr.some((x) => /bse/i.test(x))
      ? base.boardType === 'SME'
        ? 'BSE SME (M / MT)'
        : 'BSE Mainboard (B / T)'
      : null);

  const listingGroupsList = [nseGroup, bseGroup].filter((x): x is string => Boolean(x));

  // 2. Lead Managers (full array + details)
  const lmDetails: IpoLeadManagerDetail[] =
    (primary?.leadManagersList.length ?? 0) > 0
      ? primary!.leadManagersList
      : (secondary?.leadManagersList.length ?? 0) > 0
      ? secondary!.leadManagersList
      : [];

  const lmNamesSet = new Set<string>(lmDetails.map((l) => l.name));
  for (const nm of [...(primary?.leadManagersHtmlNames || []), ...(secondary?.leadManagersHtmlNames || [])]) {
    if (!lmNamesSet.has(nm)) {
      lmNamesSet.add(nm);
      lmDetails.push({ name: nm, phone: null, email: null, website: null, address: null });
    }
  }
  if (lmDetails.length === 0 && base.leadManager) {
    lmDetails.push({
      name: base.leadManager,
      phone: null,
      email: null,
      website: null,
      address: null,
    });
  }
  const leadManagerMergedStr =
    lmDetails.length > 0 ? lmDetails.map((l) => l.name).join(', ') : base.leadManager;

  // 3. Registrar Contact Details
  const registrarDetails: IpoRegistrarDetails = {
    name:
      (d.registrar_name ? stripTags(String(d.registrar_name)) : null) ||
      primary?.registrarCard?.name ||
      secondary?.registrarCard?.name ||
      base.registrar ||
      null,
    phone:
      (d.reg_phone ? stripTags(String(d.reg_phone)) : null) ||
      primary?.registrarCard?.phone ||
      secondary?.registrarCard?.phone ||
      null,
    email:
      (d.registrar_email ? String(d.registrar_email).trim() : null) ||
      primary?.registrarCard?.email ||
      secondary?.registrarCard?.email ||
      null,
    website:
      (d.reg_website ? String(d.reg_website).trim() : null) ||
      primary?.registrarCard?.website ||
      secondary?.registrarCard?.website ||
      base.rtaLink ||
      null,
    allotmentUrl:
      (d.ipo_allotment_url ? String(d.ipo_allotment_url).trim() : null) ||
      base.rtaLink ||
      (d.reg_website ? String(d.reg_website).trim() : null) ||
      null,
  };

  // 4. Company Contact Details
  const addrParts = [d.address_1, d.address_2, d.address_3, d.city_name]
    .map((p) => (p ? stripTags(String(p)) : ''))
    .filter(Boolean);
  const companyContact: IpoCompanyContact = {
    name: stripTags(String(d.company_name || base.companyName)),
    address:
      addrParts.length > 0
        ? addrParts.join(', ')
        : primary?.companyCard?.address ?? secondary?.companyCard?.address ?? null,
    city: d.city_name ? stripTags(String(d.city_name)) : null,
    phone:
      (d.phone ? stripTags(String(d.phone)) : null) ||
      primary?.companyCard?.phone ||
      secondary?.companyCard?.phone ||
      null,
    email:
      (d.email ? String(d.email).trim() : null) ||
      primary?.companyCard?.email ||
      secondary?.companyCard?.email ||
      null,
    website:
      (d.website ? String(d.website).trim() : null) ||
      primary?.companyCard?.website ||
      secondary?.companyCard?.website ||
      null,
  };

  // 5. Lot Size Details
  let lotSizeDetails: IpoLotSizeTier[] =
    (primary?.lotSizeDetails.length ?? 0) > 0
      ? primary!.lotSizeDetails
      : (secondary?.lotSizeDetails.length ?? 0) > 0
      ? secondary!.lotSizeDetails
      : [];

  const lotSizeBase = base.lotSize ?? parseNum(d.market_lot_size) ?? parseNum(d.minimum_order_quantity);
  if (lotSizeDetails.length === 0 && base.categories.length > 0) {
    for (const c of base.categories) {
      const lots = lotSizeBase && lotSizeBase > 0 ? Math.max(1, Math.round(c.minBidQuantity / lotSizeBase)) : 1;
      lotSizeDetails.push({
        category: c.categoryLabel,
        lots,
        shares: c.minBidQuantity,
        amountINR: c.minInvestmentINR,
      });
    }
  } else if (lotSizeDetails.length === 0 && lotSizeBase && refPrice) {
    const oneLotAmt = Math.round(lotSizeBase * refPrice);
    if (base.boardType === 'SME') {
      const shniLots = Math.max(3, Math.ceil(200_001 / oneLotAmt));
      const bhniLots = Math.max(shniLots + 1, Math.ceil(1_000_001 / oneLotAmt));
      lotSizeDetails = [
        { category: 'Retail / IND (Min)', lots: 2, shares: lotSizeBase * 2, amountINR: oneLotAmt * 2 },
        { category: 'S-HNI (Min)', lots: shniLots, shares: lotSizeBase * shniLots, amountINR: oneLotAmt * shniLots },
        { category: 'B-HNI (Min)', lots: bhniLots, shares: lotSizeBase * bhniLots, amountINR: oneLotAmt * bhniLots },
      ];
    } else {
      const retailMaxLots = Math.max(1, Math.floor(200_000 / oneLotAmt));
      const shniMinLots = retailMaxLots + 1;
      const shniMaxLots = Math.max(shniMinLots, Math.floor(1_000_000 / oneLotAmt));
      const bhniMinLots = shniMaxLots + 1;
      lotSizeDetails = [
        { category: 'Retail (Min)', lots: 1, shares: lotSizeBase, amountINR: oneLotAmt },
        { category: 'Retail (Max)', lots: retailMaxLots, shares: lotSizeBase * retailMaxLots, amountINR: oneLotAmt * retailMaxLots },
        { category: 'S-HNI (Min)', lots: shniMinLots, shares: lotSizeBase * shniMinLots, amountINR: oneLotAmt * shniMinLots },
        { category: 'S-HNI (Max)', lots: shniMaxLots, shares: lotSizeBase * shniMaxLots, amountINR: oneLotAmt * shniMaxLots },
        { category: 'B-HNI (Min)', lots: bhniMinLots, shares: lotSizeBase * bhniMinLots, amountINR: oneLotAmt * bhniMinLots },
      ];
    }
  }

  // Extract tier min shares for approx application count calculations
  const findLotTierShares = (pattern: RegExp): number | null => {
    const hit = lotSizeDetails.find((t) => pattern.test(t.category));
    return hit?.shares ?? null;
  };
  const retailMinShares =
    findLotTierShares(/^(?:retail|individual|ind).*min/i) ??
    (base.boardType === 'SME' && lotSizeBase ? lotSizeBase * 2 : lotSizeBase) ??
    null;
  const shniMinShares =
    findLotTierShares(/^s-?hni.*min/i) ??
    (lotSizeBase && refPrice ? Math.ceil(200_001 / (lotSizeBase * refPrice)) * lotSizeBase : null);
  const bhniMinShares =
    findLotTierShares(/^b-?hni.*min/i) ??
    (lotSizeBase && refPrice ? Math.ceil(1_000_001 / (lotSizeBase * refPrice)) * lotSizeBase : null);

  // 6. Reservation Breakdown + Approx Applications
  let reservationBreakdown =
    (parsedIg?.reservationBreakdown.length ?? 0) > 0
      ? parsedIg!.reservationBreakdown
      : (parsedCh?.reservationBreakdown.length ?? 0) > 0
      ? parsedCh!.reservationBreakdown
      : [];

  // Prefer merging Max Allottees from InvestorGain reservation table into Chittorgarh breakdown
  if (parsedCh?.reservationBreakdown.length && parsedIg?.reservationBreakdown.length) {
    reservationBreakdown = parsedCh.reservationBreakdown.map((row) => {
      const match = parsedIg.reservationBreakdown.find(
        (igRow) => igRow.category.toLowerCase().slice(0, 6) === row.category.toLowerCase().slice(0, 6)
      );
      return {
        ...row,
        maxAllottees: row.maxAllottees ?? match?.maxAllottees ?? null,
        pctOfTotalIssue: row.pctOfTotalIssue ?? match?.pctOfTotalIssue ?? null,
      };
    });
  }

  const bidding = parsedCh?.biddingDetails ?? parsedIg?.biddingDetails ?? null;

  const findResRow = (pattern: RegExp): IpoReservationRow | undefined =>
    reservationBreakdown.find((r) => pattern.test(r.category));

  const riiRow = findResRow(/^retail$|^rii$/i);
  const shniRow = findResRow(/s-?nii|snii/i);
  const bhniRow = findResRow(/b-?nii|bnii/i);
  const qibRow = findResRow(/^qib$/i);
  const anchorRow = findResRow(/anchor/i);
  const mmRow = findResRow(/market\s*maker/i);

  const retailSharesOffered =
    parseNum(bidding?.rii_offered) ??
    parseNum(d.shares_offered_rii) ??
    riiRow?.shares ??
    null;
  const shniSharesOffered =
    parseNum(bidding?.nii_offered_small) ??
    parseNum(d.shares_offered_small_nii) ??
    shniRow?.shares ??
    null;
  const bhniSharesOffered =
    parseNum(bidding?.nii_offered_big) ??
    parseNum(d.shares_offered_big_nii) ??
    bhniRow?.shares ??
    null;

  // Subscription rates fallback from Groww or Chittorgarh bidding details
  const subRatesMerged: IpoSubscriptionTier[] = [...base.subscriptionRates];
  if (subRatesMerged.length === 0 && bidding) {
    const pushTier = (cat: string, name: string, val: unknown) => {
      const n = parseNum(val);
      if (n !== null) subRatesMerged.push({ category: cat, categoryName: name, subscriptionRate: n });
    };
    pushTier('QIB', 'Qualified Institutional Buyers', bidding.qib);
    pushTier('NII', 'Non-Institutional Investors (HNI)', bidding.nii);
    pushTier('BNII', 'Big HNI (> ₹10 Lakh)', bidding.nii_big);
    pushTier('SNII', 'Small HNI (₹2–10 Lakh)', bidding.nii_small);
    pushTier('IND', 'Retail Individual Investors', bidding.rii);
    pushTier('TOTAL', 'Total Subscription', bidding.total);
  }

  const findSubRate = (pattern: RegExp): number | null => {
    const hit = subRatesMerged.find(
      (s) => pattern.test(s.category) || pattern.test(s.categoryName)
    );
    return hit?.subscriptionRate ?? null;
  };

  const riiSub = parseNum(bidding?.rii) ?? findSubRate(/^ind$|^rii$|retail/i);
  const shniSub = parseNum(bidding?.nii_small) ?? findSubRate(/snii|small/i) ?? findSubRate(/^nii$|non-?inst/i);
  const bhniSub = parseNum(bidding?.nii_big) ?? findSubRate(/bnii|big/i) ?? findSubRate(/^nii$|non-?inst/i);

  const riiSharesBidFor = parseNum(bidding?.rii_shares_bid_for);
  const shniSharesBidFor = parseNum(bidding?.nii_shares_bid_for_small);
  const bhniSharesBidFor = parseNum(bidding?.nii_shares_bid_for_big);
  const totalNiiSharesBidFor = parseNum(bidding?.nii_shares_bid_for);
  const hniMinShares = findLotTierShares(/^(?:hni|s-?hni).*min/i) ?? shniMinShares;

  const tblApps = parsedCh?.tableAppStats ?? parsedIg?.tableAppStats;

  // Treat unsplit 0 in SME fixed-price NII buckets as null so UI shows N/A or combined HNI cleanly
  const cleanShniSharesOffered = shniSharesOffered && shniSharesOffered > 0 ? shniSharesOffered : null;
  const cleanBhniSharesOffered = bhniSharesOffered && bhniSharesOffered > 0 ? bhniSharesOffered : null;
  const totalHniAppsFallback =
    tblApps?.hniApps ??
    (totalNiiSharesBidFor && hniMinShares && totalNiiSharesBidFor > 0
      ? Math.round(totalNiiSharesBidFor / hniMinShares)
      : null);

  const retailApproxApplications =
    tblApps?.retailApps ??
    (riiSharesBidFor && retailMinShares
      ? Math.round(riiSharesBidFor / retailMinShares)
      : retailSharesOffered && riiSub && retailMinShares
      ? Math.round((retailSharesOffered * riiSub) / retailMinShares)
      : null);

  const shniApproxApplications =
    (tblApps?.shniApps && tblApps.shniApps > 0 ? tblApps.shniApps : null) ??
    (shniSharesBidFor && shniSharesBidFor > 0 && shniMinShares
      ? Math.round(shniSharesBidFor / shniMinShares)
      : cleanShniSharesOffered && shniSub && shniMinShares
      ? Math.round((cleanShniSharesOffered * shniSub) / shniMinShares)
      : !cleanShniSharesOffered
      ? totalHniAppsFallback
      : null);

  const bhniApproxApplications =
    (tblApps?.bhniApps && tblApps.bhniApps > 0 ? tblApps.bhniApps : null) ??
    (bhniSharesBidFor && bhniSharesBidFor > 0 && bhniMinShares
      ? Math.round(bhniSharesBidFor / bhniMinShares)
      : cleanBhniSharesOffered && bhniSub && bhniMinShares
      ? Math.round((cleanBhniSharesOffered * bhniSub) / bhniMinShares)
      : null);

  const retailMaxAllottees =
    riiRow?.maxAllottees ??
    (retailSharesOffered && retailMinShares ? Math.floor(retailSharesOffered / retailMinShares) : null);
  const shniMaxAllottees =
    shniRow?.maxAllottees ??
    (cleanShniSharesOffered && shniMinShares ? Math.floor(cleanShniSharesOffered / shniMinShares) : null);
  const bhniMaxAllottees =
    bhniRow?.maxAllottees ??
    (cleanBhniSharesOffered && bhniMinShares ? Math.floor(cleanBhniSharesOffered / bhniMinShares) : null);

  const applicationStats: IpoApplicationStats = {
    retailPortionPct:
      riiRow?.pctOfNetIssue ||
      riiRow?.pctOfTotalIssue ||
      (d.shares_offered_rii_percentage_temp ? stripTags(String(d.shares_offered_rii_percentage_temp)) : null),
    retailSharesOffered,
    retailMaxAllottees,
    retailApproxApplications,
    shniPortionPct: shniRow?.pctOfNetIssue || shniRow?.pctOfTotalIssue || null,
    shniSharesOffered: cleanShniSharesOffered,
    shniMaxAllottees,
    shniApproxApplications,
    bhniPortionPct: bhniRow?.pctOfNetIssue || bhniRow?.pctOfTotalIssue || null,
    bhniSharesOffered: cleanBhniSharesOffered,
    bhniMaxAllottees,
    bhniApproxApplications,
    totalApplicationsReported:
      tblApps?.totalApps ?? parseNum(bidding?.total_application) ?? parseNum(bidding?.no_of_application),
    anchorShares: parseNum(d.shares_offered_anchor_investor) ?? anchorRow?.shares ?? null,
    qibShares: parseNum(d.shares_offered_qib) ?? qibRow?.shares ?? null,
    marketMakerShares: parseNum(d.shares_offered_market_maker) ?? mmRow?.shares ?? null,
  };

  // 7. Shareholding & Promoters
  const preShares =
    primary?.shareholding.preIssueShares ??
    secondary?.shareholding.preIssueShares ??
    parseNum(d.total_shareholding_pre_issue);
  const postShares =
    primary?.shareholding.postIssueShares ??
    secondary?.shareholding.postIssueShares ??
    parseNum(d.total_shareholding_post_issue);

  const prePromPct =
    primary?.shareholding.preIssuePromoterPct ??
    secondary?.shareholding.preIssuePromoterPct ??
    parseNum(d.promoter_shareholding_pre_issue);
  const postPromPct =
    primary?.shareholding.postIssuePromoterPct ??
    secondary?.shareholding.postIssuePromoterPct ??
    parseNum(d.promoter_shareholding_post_issue);

  const shareholding: IpoShareholdingBreakdown = {
    preIssuePromoterPct: prePromPct,
    postIssuePromoterPct: postPromPct,
    preIssuePublicPct:
      primary?.shareholding.preIssuePublicPct ??
      secondary?.shareholding.preIssuePublicPct ??
      (prePromPct !== null ? Number((100 - prePromPct).toFixed(2)) : null),
    postIssuePublicPct:
      primary?.shareholding.postIssuePublicPct ??
      secondary?.shareholding.postIssuePublicPct ??
      (postPromPct !== null ? Number((100 - postPromPct).toFixed(2)) : null),
    preIssueShares: preShares,
    postIssueShares: postShares,
  };

  const promoters =
    (primary?.promoters.length ?? 0) > 0
      ? primary!.promoters
      : (secondary?.promoters.length ?? 0) > 0
      ? secondary!.promoters
      : [];

  // 8. 3-Year Financials
  let financialPeriods =
    (primary?.financialPeriods.length ?? 0) > 0
      ? primary!.financialPeriods
      : (secondary?.financialPeriods.length ?? 0) > 0
      ? secondary!.financialPeriods
      : icParsed?.financialPeriods ?? [];

  let financialStatements =
    (primary?.financialStatements.length ?? 0) > 0
      ? primary!.financialStatements
      : (secondary?.financialStatements.length ?? 0) > 0
      ? secondary!.financialStatements
      : icParsed?.financialStatements ?? [];

  const financialsSeries: IpoFinancialSeries[] = [...base.financials];
  if (financialsSeries.length === 0 && financialStatements.length > 0 && financialPeriods.length > 0) {
    for (const row of financialStatements) {
      if (/assets|income|revenue|profit|net worth|reserves|borrowing/i.test(row.metric)) {
        const yearly: Record<string, number> = {};
        for (const p of financialPeriods) {
          const val = row.values[p];
          if (typeof val === 'number' && Number.isFinite(val)) yearly[p] = val;
        }
        if (Object.keys(yearly).length > 0) {
          financialsSeries.push({ title: row.metric, yearly, quarterly: {} });
        }
      }
    }
  }

  // 9. Valuations (ROE, ROCE, Debt/Equity, RoNW, PAT Margin, Price to Book, Market Cap)
  const vPrimary = primary?.valuations ?? {};
  const vSecondary = secondary?.valuations ?? {};
  const vIc = icParsed?.valuations ?? {};

  const navINR = vPrimary.navINR ?? vSecondary.navINR ?? vIc.navINR ?? null;
  let priceToBook = vPrimary.priceToBook ?? vSecondary.priceToBook ?? null;
  if (priceToBook === null && refPrice && navINR && navINR > 0) {
    priceToBook = Number((refPrice / navINR).toFixed(2));
  }

  const mcapPreCr =
    vPrimary.marketCapPreCr ??
    vSecondary.marketCapPreCr ??
    parseNum(d.market_cap_pre) ??
    (preShares && refPrice ? Number(((preShares * refPrice) / 1e7).toFixed(2)) : null);
  let mcapPostCr =
    vPrimary.marketCapPostCr ??
    vSecondary.marketCapPostCr ??
    parseNum(d.market_cap_post) ??
    parseNum(d.market_cap);
  if (mcapPostCr === null && postShares && refPrice) {
    mcapPostCr = Number(((postShares * refPrice) / 1e7).toFixed(2));
  }

  const valuations: IpoValuationMetrics = {
    periodLabel: vPrimary.periodLabel ?? vSecondary.periodLabel ?? null,
    roePct: vPrimary.roePct ?? vSecondary.roePct ?? vIc.roePct ?? parseNum(d.kpi_roe) ?? parseNum(d.kpi_roe_2),
    rocePct: vPrimary.rocePct ?? vSecondary.rocePct ?? vIc.rocePct ?? parseNum(d.kpi_roce) ?? parseNum(d.kpi_roce_2),
    debtEquity:
      vPrimary.debtEquity ??
      vSecondary.debtEquity ??
      vIc.debtEquity ??
      parseNum(d.kpi_debt_equity) ??
      parseNum(d.kpi_debt_equity_2),
    ronwPct: vPrimary.ronwPct ?? vSecondary.ronwPct ?? vIc.ronwPct ?? parseNum(d.kpi_ronw) ?? parseNum(d.kpi_ronw_2),
    patMarginPct:
      vPrimary.patMarginPct ?? vSecondary.patMarginPct ?? parseNum(d.kpi_pat_margin) ?? parseNum(d.kpi_pat_margin_2),
    ebitdaMarginPct: vPrimary.ebitdaMarginPct ?? vSecondary.ebitdaMarginPct ?? vIc.ebitdaMarginPct ?? null,
    priceToBook,
    navINR,
    epsPre: vPrimary.epsPre ?? vSecondary.epsPre ?? null,
    epsPost: vPrimary.epsPost ?? vSecondary.epsPost ?? null,
    pePre: vPrimary.pePre ?? vSecondary.pePre ?? parseNum(d.pe_ratio),
    pePost: vPrimary.pePost ?? vSecondary.pePost ?? parseNum(d.post_pe_ratio),
    marketCapPreCr: mcapPreCr,
    marketCapPostCr: mcapPostCr,
  };

  // 10. Peers Comparison (merge Groww peerList + IPOCentral Peers + Groww Live Stock/Sector Peers)
  let peersComparison: IpoPeerComparisonItem[] = [];

  if (Array.isArray(base.peerList) && base.peerList.length > 0) {
    for (const rawPeer of base.peerList) {
      const p = rawPeer as Record<string, unknown>;
      const nm = String(p.name || p.companyName || p.shortName || '').trim();
      if (!nm) continue;
      peersComparison.push({
        companyName: nm,
        symbol: p.symbol ? String(p.symbol) : null,
        revenueCr: parseNum(p.revenue ?? p.revenueCr),
        marketCapCr: parseNum(p.marketCap ?? p.marketCapCr),
        peRatio: parseNum(p.peRatio ?? p.pe),
        pbRatio: parseNum(p.pbRatio ?? p.pb),
        ronwPct: parseNum(p.ronw ?? p.ronwPct),
        roePct: parseNum(p.roe ?? p.roePct),
        navINR: parseNum(p.nav ?? p.navINR),
      });
    }
  }

  if (peersComparison.length === 0 && icParsed?.peers && icParsed.peers.length > 0) {
    peersComparison = icParsed.peers.map((p) => ({
      ...p,
      pbRatio:
        p.pbRatio ??
        (p.isTargetCompany && valuations.priceToBook !== null ? valuations.priceToBook : null),
      marketCapCr:
        p.marketCapCr ??
        (p.isTargetCompany && valuations.marketCapPostCr !== null ? valuations.marketCapPostCr : null),
    }));
  }

  if (peersComparison.length === 0 && (parsedCh?.peersComparison.length ?? 0) > 0) {
    peersComparison = parsedCh!.peersComparison.map((p) => ({
      ...p,
      pbRatio:
        p.pbRatio ??
        (p.isTargetCompany && valuations.priceToBook !== null ? valuations.priceToBook : null),
      peRatio:
        p.peRatio ??
        (p.isTargetCompany ? valuations.pePost ?? valuations.pePre : null),
      marketCapCr:
        p.marketCapCr ??
        (p.isTargetCompany && valuations.marketCapPostCr !== null ? valuations.marketCapPostCr : null),
    }));
  }

  // Enrich listed IPO fundamentals + Peers with live Groww NSE/BSE P/E, P/B, Market Cap
  const targetQuery = base.isListed
    ? base.nseScripCode || base.symbol || base.companyShortName
    : base.sector || (d.company_sector ? String(d.company_sector) : '') || '';

  if (base.isListed || peersComparison.length === 0) {
    const growwLive = await fetchGrowwStockAndPeers(targetQuery, base.isListed);
    if (growwLive) {
      if (base.isListed) {
        valuations.pePost = valuations.pePost ?? growwLive.peRatio;
        valuations.priceToBook = valuations.priceToBook ?? growwLive.pbRatio;
        valuations.marketCapPostCr = valuations.marketCapPostCr ?? growwLive.marketCapCr;
        valuations.roePct = valuations.roePct ?? growwLive.roePct;
        valuations.debtEquity = valuations.debtEquity ?? growwLive.debtEquity;
        valuations.navINR = valuations.navINR ?? growwLive.bookValueINR;
        if (shareholding.postIssuePromoterPct === null && growwLive.promoterPct !== null) {
          shareholding.postIssuePromoterPct = growwLive.promoterPct;
          shareholding.postIssuePublicPct = growwLive.publicPct;
        }
      }
      if (peersComparison.length === 0 && growwLive.peers.length > 0) {
        peersComparison = [
          {
            companyName: base.companyShortName || base.companyName,
            symbol: base.nseScripCode || base.symbol || null,
            revenueCr: null,
            marketCapCr: valuations.marketCapPostCr ?? valuations.marketCapPreCr,
            peRatio: valuations.pePost ?? valuations.pePre,
            pbRatio: valuations.priceToBook,
            ronwPct: valuations.ronwPct,
            roePct: valuations.roePct,
            navINR: valuations.navINR,
            isTargetCompany: true,
          },
          ...growwLive.peers,
        ];
      }
    }
  }

  // Enrich listed/prospectus peer rows missing P/B Ratio or Market Cap using Groww Stock API (top 3 listed peers)
  const needsPb = peersComparison.filter((p) => !p.isTargetCompany && p.pbRatio === null).slice(0, 4);
  if (needsPb.length > 0) {
    const enrichedPeers = await Promise.all(
      needsPb.map(async (p) => {
        const stats = await fetchGrowwStockAndPeers(p.companyName, true);
        return { name: p.companyName, stats };
      })
    );
    peersComparison = peersComparison.map((p) => {
      const hit = enrichedPeers.find((e) => e.name === p.companyName)?.stats;
      if (!hit) return p;
      return {
        ...p,
        symbol: p.symbol ?? hit.symbol,
        pbRatio: p.pbRatio ?? hit.pbRatio,
        peRatio: p.peRatio ?? hit.peRatio,
        marketCapCr: p.marketCapCr ?? hit.marketCapCr,
        roePct: p.roePct ?? hit.roePct,
      };
    });
  }

  // 11. Know Before Investing (Strengths & Risks)
  const prosSet = new Set<string>(base.pros);
  for (const s of [
    ...(primary?.strengths || []),
    ...(secondary?.strengths || []),
    ...(icParsed?.strengths || []),
  ]) {
    if (!prosSet.has(s)) prosSet.add(s);
  }
  const consSet = new Set<string>(base.cons);
  for (const r of [
    ...(primary?.risks || []),
    ...(secondary?.risks || []),
    ...(icParsed?.risks || []),
  ]) {
    if (!consSet.has(r)) consSet.add(r);
  }

  const nextSourceUrls = [...base.sourceUrls];
  if (resolvedChUrl && !nextSourceUrls.includes(resolvedChUrl)) nextSourceUrls.push(resolvedChUrl);
  if (igUrl && !nextSourceUrls.includes(igUrl)) nextSourceUrls.push(igUrl);

  const issueObjects =
    (primary?.issueObjects.length ?? 0) > 0
      ? primary!.issueObjects
      : (secondary?.issueObjects.length ?? 0) > 0
      ? secondary!.issueObjects
      : [];

  return {
    ...base,
    chittorgarhUrl: resolvedChUrl ?? base.chittorgarhUrl,
    exchanges: exchangesArr,
    listingGroups: listingGroupsList.length > 0 ? listingGroupsList : base.listingGroups,
    leadManager: leadManagerMergedStr,
    leadManagers: lmDetails.map((l) => l.name),
    registrar: registrarDetails.name ?? base.registrar,
    rtaLink: registrarDetails.allotmentUrl ?? base.rtaLink,
    documentUrl:
      base.documentUrl ||
      (d.prospectus_rhp ? String(d.prospectus_rhp).trim() : null) ||
      (d.final_prospectus ? String(d.final_prospectus).trim() : null) ||
      (d.prospectus_drhp ? String(d.prospectus_drhp).trim() : null) ||
      null,
    bseScripCode: base.bseScripCode || (d.bse_scripcode ? String(d.bse_scripcode) : null) || (d.bse_cd ? String(d.bse_cd) : null),
    nseScripCode: base.nseScripCode || (d.nse_symbol ? String(d.nse_symbol) : null) || (d.nse_cd ? String(d.nse_cd) : null),
    sector: base.sector || (d.company_sector ? stripTags(String(d.company_sector)) : null),
    faceValue: base.faceValue ?? parseNum(d.face_value),
    lotSize: base.lotSize ?? lotSizeBase,
    subscriptionRates: subRatesMerged,
    overallSubscription:
      base.overallSubscription ??
      parseNum(bidding?.total) ??
      subRatesMerged.find((s) => s.category.toUpperCase() === 'TOTAL')?.subscriptionRate ??
      null,
    financials: financialsSeries,
    pros: Array.from(prosSet),
    cons: Array.from(consSet),
    aboutCompany:
      base.aboutCompany ||
      (d.about_company || d.company_incorporation
        ? {
            yearFounded: d.company_incorporation ? String(d.company_incorporation) : undefined,
            aboutCompany: d.about_company ? stripTags(String(d.about_company)) : undefined,
          }
        : null),
    sourceUrls: nextSourceUrls,
    listingGroupDetail: {
      nseGroup,
      bseGroup,
      exchangesLabel: exchangesArr.join(' / '),
    },
    leadManagersList: lmDetails,
    registrarDetails,
    companyContact,
    lotSizeDetails,
    reservationBreakdown,
    applicationStats,
    valuations,
    financialPeriods,
    financialStatements,
    peersComparison,
    shareholding,
    promoters,
    issueObjects,
  };
}
