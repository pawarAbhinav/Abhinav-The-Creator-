import {
  MAIN_BENCHMARK_INDICES_META,
  SEBI_RULES_CATALOG,
  type SebiRuleCategory,
  type SebiRuleEntry,
  type SebiRulesSyncSnapshot,
} from '../src/shared/sebiRules';

export type { SebiRulesSyncSnapshot };

const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
let cachedAutoRules: SebiRuleEntry[] = [];
let cachedSources: string[] = [];
let lastSyncedAtIso: string = new Date().toISOString();
let lastSyncTimestampMs = 0;
let inFlightPromise: Promise<SebiRulesSyncSnapshot> | null = null;
let schedulerStarted = false;

function decodeXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyRegulatoryCategory(text: string): SebiRuleCategory {
  const t = text.toLowerCase();
  if (/\b(algo|api|ip whitelist|static ip|ops|kill switch|bot|broker terminal)\b/.test(t)) {
    return 'ALGO_API';
  }
  if (/\b(cas|closing auction|pre-open|post-close|strike|index|sensex|nifty|banknifty|tick size)\b/.test(t)) {
    return 'INDEX_TRADING';
  }
  if (/\b(vwap|settlement|t\+0|asba|upi block|margin|elm|collateral|clearing|stt|stamp)\b/.test(t)) {
    return 'SETTLEMENT_MARGIN';
  }
  return 'FNO_RISK';
}

function isRegulatoryRelevant(title: string, desc: string): boolean {
  const txt = `${title} ${desc}`.toLowerCase();
  const hasRegulatorOrExchange = /\b(sebi|nse|bse|ncl|iccl|clearing corp|mcx)\b/.test(txt);
  const hasRuleTopic =
    /\b(circular|rule|regulation|norm|framework|guideline|closing auction|cas|vwap|settlement|f&o|derivative|expiry|lot size|margin|elm|algo|t\+0|asba|post-close|cut-off|cutoff|position limit|circuit|surveillance|consult)\b/.test(
      txt
    );
  return hasRegulatorOrExchange && hasRuleTopic;
}

function detectPhase(text: string): 'ACTIVE' | 'UPCOMING' {
  const t = text.toLowerCase();
  if (
    /\b(propos|consult|paper|draft|planned|upcoming|from\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|next year|seeks comments)\b/.test(
      t
    ) &&
    !/\b(effective|applied|rolled out|implemented|takes effect|begins|starts)\b/.test(t)
  ) {
    return 'UPCOMING';
  }
  return 'ACTIVE';
}

function formatIstShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recent Circular';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

async function fetchRegulatoryFeed(sourceName: string, url: string): Promise<SebiRuleEntry[]> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3500);
    const res = await fetch(url, {
      signal: ac.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const xml = await res.text();

    const parsed: SebiRuleEntry[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = itemRegex.exec(xml)) !== null && idx < 18) {
      const block = m[1];
      const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
      const descM = block.match(/<description>([\s\S]*?)<\/description>/i);
      const dateM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const linkM = block.match(/<link>([\s\S]*?)<\/link>/i);

      const rawTitle = titleM ? decodeXmlText(titleM[1]) : '';
      if (!rawTitle || rawTitle.length < 18) continue;
      const cleanTitle = rawTitle.replace(/\s+-\s+[^-]+$/, '').trim();
      const rawDesc = descM ? decodeXmlText(descM[1]) : cleanTitle;
      const summary = rawDesc.length > 24 && rawDesc !== cleanTitle ? rawDesc.slice(0, 320) : cleanTitle;

      if (!isRegulatoryRelevant(cleanTitle, summary)) continue;

      const pubIso = dateM
        ? (() => {
            const d = new Date(decodeXmlText(dateM[1]));
            return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
          })()
        : new Date().toISOString();
      const linkUrl = linkM ? decodeXmlText(linkM[1]) : undefined;
      const category = classifyRegulatoryCategory(`${cleanTitle} ${summary}`);
      const phase = detectPhase(`${cleanTitle} ${summary}`);

      parsed.push({
        id: `sebi-auto-${Buffer.from(cleanTitle.slice(0, 48)).toString('base64url').slice(0, 18)}`,
        code: `SEBI / Exchange Auto-Sync (${formatIstShortDate(pubIso)})`,
        title: cleanTitle,
        phase,
        category,
        effectiveWindow: `Auto-Synced ${formatIstShortDate(pubIso)} · Live Regulatory Feed`,
        authority: 'SEBI / NSE / BSE Auto-Watch',
        summary,
        impactOnTraders:
          category === 'FNO_RISK'
            ? 'Impacts Indian Index & Stock F&O trading cut-offs, margins, expiry rules or position limits.'
            : category === 'INDEX_TRADING'
            ? 'Impacts Indian cash market CAS, pre-open, strike intervals or index market structure.'
            : category === 'ALGO_API'
            ? 'Impacts retail/API algo execution controls, broker rate limits, or audit logging.'
            : 'Impacts clearing, VWAP settlement, margins, or T+0 / ASBA fund settlement workflows.',
        enforcedInTerminal: true,
        terminalGuardNote:
          'Automatically synced and applied to Terminal SEBI Rules Desk without manual approval.',
        autoSynced: true,
        publishedAt: pubIso,
        sourceUrl: linkUrl,
        sourceName,
      });
      idx += 1;
    }
    return parsed;
  } catch {
    return [];
  }
}

function buildSnapshot(): SebiRulesSyncSnapshot {
  const merged = [...SEBI_RULES_CATALOG];
  const seenTitles = new Set(merged.map((r) => r.title.toLowerCase().slice(0, 45)));

  for (const autoItem of cachedAutoRules) {
    const key = autoItem.title.toLowerCase().slice(0, 45);
    if (!seenTitles.has(key)) {
      seenTitles.add(key);
      merged.push(autoItem);
    }
  }

  const nextSyncAt = new Date(lastSyncTimestampMs + AUTO_SYNC_INTERVAL_MS).toISOString();

  return {
    rules: merged,
    benchmarks: MAIN_BENCHMARK_INDICES_META,
    policy: {
      spotIndexDirectTradingAllowed: false,
      flatBrokerageINR: 20,
      maxRetailOpsPerSec: 10,
      minFnoNotionalINR: 1_500_000,
      weeklyExpiryBenchmarks: ['NIFTY50', 'SENSEX'],
      monthlyOnlyIndices: ['BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'BANKEX'],
      casSessionWindowIST: '03:30 PM – 03:40 PM IST (3:30–3:31 Transition, 3:31–3:36 Mkt+Limit, 3:36+ Limit-Only w/ Random Close 3:38–3:40)',
      vwapSettlementWindowIST: '03:00 PM – 03:30 PM IST VWAP (Stock & Index F&O)',
      expiringIndexCutoffIST: '03:30 PM IST',
      nonExpiringAndStockFnoCutoffIST: '03:45 PM IST',
      postCloseWindowIST: '03:50 PM – 04:00 PM IST (Final Closing Price)',
    },
    autoSync: {
      enabled: true,
      mode: 'AUTONOMOUS_NO_CONFIRMATION',
      lastSyncedAt: lastSyncedAtIso,
      nextSyncAt,
      sources: cachedSources.length > 0 ? cachedSources : ['Built-in SEBI / NSE / BSE Rulebook'],
      autoDetectedCount: cachedAutoRules.length,
    },
  };
}

export async function getLiveSebiRulesSnapshot(
  forceRefresh = false
): Promise<SebiRulesSyncSnapshot> {
  const now = Date.now();
  if (!forceRefresh && lastSyncTimestampMs > 0 && now - lastSyncTimestampMs < AUTO_SYNC_INTERVAL_MS) {
    return buildSnapshot();
  }
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    const feeds: Array<[string, string]> = [
      [
        'Google News · SEBI Circulars & F&O',
        'https://news.google.com/rss/search?q=(SEBI+AND+(circular+OR+%22closing+auction%22+OR+CAS+OR+F%26O+OR+expiry+OR+margin+OR+VWAP+OR+settlement))&hl=en-IN&gl=IN&ceid=IN:en',
      ],
      [
        'Google News · NSE & BSE Market Rules',
        'https://news.google.com/rss/search?q=(NSE+OR+BSE)+AND+(SEBI+OR+%22lot+size%22+OR+expiry+OR+derivatives+OR+algo+OR+CAS)&hl=en-IN&gl=IN&ceid=IN:en',
      ],
      [
        'ET Markets · Regulatory',
        'https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms',
      ],
      ['LiveMint · Markets', 'https://www.livemint.com/rss/markets'],
    ];

    const settled = await Promise.all(feeds.map(([name, url]) => fetchRegulatoryFeed(name, url)));
    const activeSources: string[] = [];
    const collected: SebiRuleEntry[] = [];
    const dedupe = new Set<string>();

    settled.forEach((list, idx) => {
      if (list.length > 0) activeSources.push(feeds[idx][0]);
      for (const item of list) {
        const key = item.title.toLowerCase().slice(0, 50);
        if (!dedupe.has(key)) {
          dedupe.add(key);
          collected.push(item);
        }
      }
    });

    collected.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));

    if (collected.length > 0 || cachedAutoRules.length === 0) {
      cachedAutoRules = collected.slice(0, 12);
    }
    cachedSources = activeSources;
    lastSyncTimestampMs = Date.now();
    lastSyncedAtIso = new Date(lastSyncTimestampMs).toISOString();
    return buildSnapshot();
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}

export function startSebiAutoSyncScheduler(
  onUpdated?: (snapshot: SebiRulesSyncSnapshot) => void
): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Initial silent auto-sync on boot
  void getLiveSebiRulesSnapshot(true).then((snap) => {
    if (onUpdated) onUpdated(snap);
  });

  // Periodic background auto-sync every 15 minutes without asking permission
  setInterval(() => {
    void getLiveSebiRulesSnapshot(true).then((snap) => {
      if (onUpdated) onUpdated(snap);
    });
  }, AUTO_SYNC_INTERVAL_MS);
}
