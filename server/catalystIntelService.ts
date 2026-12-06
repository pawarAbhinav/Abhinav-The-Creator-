import type {
  AiCatalystFeedItem,
  CandleBar,
  CandlestickTimeframeSignal,
  CatalystReasonCategory,
  Timeframe,
} from '../src/shared/types';

const RSS_CACHE_TTL_MS = 180_000;
let cachedFeed: { items: AiCatalystFeedItem[]; sources: string[]; expiresAt: number } | null = null;

const SYMBOL_KEYWORDS: Array<{ symbol: string; terms: string[] }> = [
  { symbol: 'NIFTY50', terms: ['nifty 50', 'nifty50', 'nifty', 'nse', 'indian equities', 'dalal street'] },
  { symbol: 'BANKNIFTY', terms: ['bank nifty', 'banknifty', 'nifty bank', 'banking stocks', 'rbi', 'rate cut', 'repo rate'] },
  { symbol: 'FINNIFTY', terms: ['finnifty', 'financial services', 'nbfc'] },
  { symbol: 'MIDCPNIFTY', terms: ['midcap', 'midcpnifty', 'smallcap'] },
  { symbol: 'SENSEX', terms: ['sensex', 'bse', 'bse 30'] },
  { symbol: 'BANKEX', terms: ['bankex', 'private banks', 'psu banks'] },
  { symbol: 'RELIANCE', terms: ['reliance', 'jio', 'ril', 'ambani'] },
  { symbol: 'TCS', terms: ['tcs', 'tata consultancy'] },
  { symbol: 'HDFCBANK', terms: ['hdfc bank', 'hdfcbank', 'hdfc'] },
  { symbol: 'INFY', terms: ['infosys', 'infy'] },
  { symbol: 'ICICIBANK', terms: ['icici bank', 'icicibank', 'icici'] },
  { symbol: 'SBIN', terms: ['sbi', 'state bank of india', 'sbin'] },
  { symbol: 'BHARTIARTL', terms: ['bharti airtel', 'airtel', 'bhartiartl'] },
  { symbol: 'AXISBANK', terms: ['axis bank', 'axisbank'] },
  { symbol: 'KOTAKBANK', terms: ['kotak', 'kotakbank'] },
  { symbol: 'LT', terms: ['larsen', 'l&t', 'l & t', 'infra order'] },
  { symbol: 'ITC', terms: ['itc ', 'itc ltd', 'fmcg'] },
  { symbol: 'TATAMOTORS', terms: ['tata motors', 'tatamotors', 'jlr', 'ev sales'] },
  { symbol: 'MCXGOLD', terms: ['gold', 'bullion', 'mcx gold', 'safe haven'] },
  { symbol: 'MCXSILVER', terms: ['silver', 'mcx silver'] },
  { symbol: 'MCXCRUDEOIL', terms: ['crude', 'brent', 'opec', 'oil price', 'wti', 'strait of hormuz', 'middle east'] },
  { symbol: 'MCXNATGAS', terms: ['natural gas', 'lng', 'natgas'] },
  { symbol: 'MCXCOPPER', terms: ['copper', 'base metals', 'industrial metals'] },
  { symbol: 'USDINR', terms: ['rupee', 'usdinr', 'dollar', 'forex', 'fed', 'fomc', 'treasury yield'] },
  { symbol: 'EURINR', terms: ['euro', 'ecb', 'eurinr'] },
  { symbol: 'GBPINR', terms: ['pound', 'boe', 'gbpinr'] },
  { symbol: 'JPYINR', terms: ['yen', 'boj', 'jpyinr'] },
];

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

function classifyCatalyst(title: string, summary: string): {
  category: CatalystReasonCategory;
  categoryLabel: string;
  impactBias: AiCatalystFeedItem['impactBias'];
} {
  const txt = `${title} ${summary}`.toLowerCase();

  // Priority classification across all user-requested real-world drivers
  if (
    /\b(war|missile|strike|conflict|ukraine|russia|iran|israel|gaza|taiwan|nato|geopolitic|sanction|tariff|trade war|ceasefire)\b/.test(
      txt
    )
  ) {
    const bullishRelief = /\b(ceasefire|peace|truce|de-escalat|ease)\b/.test(txt);
    return {
      category: 'WORLD_WAR_GEO',
      categoryLabel: 'World / War / Geopolitical',
      impactBias: bullishRelief ? 'BULLISH' : 'VOLATILE',
    };
  }

  if (
    /\b(dividend|buyback|bonus|split|stock split|ex-date|record date|rights issue|corporate action)\b/.test(
      txt
    )
  ) {
    return {
      category: 'DIVIDEND_BUYBACK_BONUS_SPLIT',
      categoryLabel: 'Dividend / Buyback / Bonus / Split',
      impactBias: 'BULLISH',
    };
  }

  if (
    /\b(q1|q2|q3|q4|quarterly result|annual result|net profit|revenue|ebitda|earnings|margin|pat jumps|pat falls|guidance)\b/.test(
      txt
    )
  ) {
    const neg = /\b(fall|drop|decline|miss|loss|slump|weak)\b/.test(txt);
    return {
      category: 'RESULTS_EARNINGS',
      categoryLabel: 'Quarterly / Annual Results',
      impactBias: neg ? 'BEARISH' : 'BULLISH',
    };
  }

  if (
    /\b(budget|parliament|election|cabinet|ministry|government|policy|gst|tax|modi|rbi|mpc|sebi|fiscal|subsidy|capex)\b/.test(
      txt
    )
  ) {
    const neg = /\b(hike tax|crackdown|penalty|restrict|tighten|deficit concern)\b/.test(txt);
    const pos = /\b(cut|boost|relief|capex|reform|approve|stimulus|support)\b/.test(txt);
    return {
      category: 'POLITICAL_BUDGET',
      categoryLabel: 'Political / Budget / RBI Policy',
      impactBias: neg ? 'BEARISH' : pos ? 'BULLISH' : 'VOLATILE',
    };
  }

  if (
    /\b(contract|order win|bagged|awarded|mou|acquisition|merger|partnership|deal|launch|event|agm|board meet)\b/.test(
      txt
    )
  ) {
    return {
      category: 'CONTRACT_EVENT',
      categoryLabel: 'Contract / Order / Corporate Event',
      impactBias: 'BULLISH',
    };
  }

  if (/\b(fii|fpi|dii|foreign institutional|mutual fund|bulk deal|block deal)\b/.test(txt)) {
    const sell = /\b(outflow|sell|offload|net seller|pull out)\b/.test(txt);
    return {
      category: 'FII_DII',
      categoryLabel: 'FII / DII Institutional Flow',
      impactBias: sell ? 'BEARISH' : 'BULLISH',
    };
  }

  const negWords = /\b(fall|slump|crash|drop|plunge|selloff|sell-off|weak|decline|bearish|fear)\b/.test(
    txt
  );
  const posWords = /\b(rally|surge|gain|jump|rise|record|high|bullish|climb|rebound)\b/.test(txt);
  return {
    category: 'WORLD_WAR_GEO',
    categoryLabel: 'Global & India Macro Event',
    impactBias: negWords && !posWords ? 'BEARISH' : posWords && !negWords ? 'BULLISH' : 'NEUTRAL',
  };
}

function extractMatchingSymbols(title: string, summary: string): string[] {
  const txt = ` ${title} ${summary} `.toLowerCase();
  const matched = new Set<string>();
  for (const entry of SYMBOL_KEYWORDS) {
    if (entry.terms.some((term) => txt.includes(term))) {
      matched.add(entry.symbol);
    }
  }
  if (matched.size === 0) {
    matched.add('NIFTY50');
    matched.add('SENSEX');
  }
  return Array.from(matched);
}

async function fetchRssSource(name: string, url: string): Promise<AiCatalystFeedItem[]> {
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
    const items: AiCatalystFeedItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    let count = 0;
    while ((m = itemRegex.exec(xml)) !== null && count < 14) {
      const block = m[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const rawTitle = titleMatch ? decodeXmlText(titleMatch[1]) : '';
      if (!rawTitle || rawTitle.length < 12) continue;
      const rawDesc = descMatch ? decodeXmlText(descMatch[1]).slice(0, 260) : rawTitle;
      const pubIso = dateMatch
        ? (() => {
            const d = new Date(decodeXmlText(dateMatch[1]));
            return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
          })()
        : new Date().toISOString();

      const classified = classifyCatalyst(rawTitle, rawDesc);
      const relatedSymbols = extractMatchingSymbols(rawTitle, rawDesc);
      items.push({
        id: `cat-${name.toLowerCase().replace(/\s+/g, '-')}-${count}-${rawTitle.slice(0, 16)}`,
        category: classified.category,
        categoryLabel: classified.categoryLabel,
        headline: rawTitle,
        source: name,
        publishedAt: pubIso,
        impactBias: classified.impactBias,
        relatedSymbols,
        summary: rawDesc || rawTitle,
      });
      count += 1;
    }
    return items;
  } catch {
    return [];
  }
}

export async function fetchLiveCatalystFeed(
  forceRefresh = false
): Promise<{ items: AiCatalystFeedItem[]; sources: string[] }> {
  if (!forceRefresh && cachedFeed && cachedFeed.expiresAt > Date.now()) {
    return { items: cachedFeed.items, sources: cachedFeed.sources };
  }

  const feeds: Array<[string, string]> = [
    ['Economic Times Markets', 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms'],
    ['ET Stocks & Corporate', 'https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms'],
    ['ET Economy & Policy', 'https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms'],
    ['Moneycontrol Buzzing Stocks', 'https://www.moneycontrol.com/rss/buzzingstocks.xml'],
    ['LiveMint Markets', 'https://www.livemint.com/rss/markets'],
    [
      'Google News India Corporate/Macro',
      'https://news.google.com/rss/search?q=(dividend+OR+buyback+OR+bonus+OR+%22quarterly+results%22+OR+budget+OR+RBI+OR+war)+India+NSE&hl=en-IN&gl=IN&ceid=IN:en',
    ],
  ];

  const results = await Promise.all(feeds.map(([name, url]) => fetchRssSource(name, url)));
  const sources: string[] = [];
  const merged: AiCatalystFeedItem[] = [];
  const seenTitle = new Set<string>();

  results.forEach((list, idx) => {
    if (list.length > 0) sources.push(feeds[idx][0]);
    for (const item of list) {
      const key = item.headline.toLowerCase().slice(0, 60);
      if (!seenTitle.has(key)) {
        seenTitle.add(key);
        merged.push(item);
      }
    }
  });

  merged.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const finalItems = merged.slice(0, 45);
  cachedFeed = {
    items: finalItems,
    sources,
    expiresAt: Date.now() + RSS_CACHE_TTL_MS,
  };
  return { items: finalItems, sources };
}

export function detectCandlestickPattern(
  candles: CandleBar[],
  timeframe: Timeframe
): CandlestickTimeframeSignal {
  if (candles.length < 4) {
    return { timeframe, pattern: 'Consolidation Bar', bias: 'NEUTRAL', strength: 1 };
  }

  const c1 = candles[candles.length - 1];
  const c2 = candles[candles.length - 2];
  const c3 = candles[candles.length - 3];

  const body1 = Math.abs(c1.close - c1.open);
  const range1 = Math.max(1e-6, c1.high - c1.low);
  const upperWick1 = c1.high - Math.max(c1.open, c1.close);
  const lowerWick1 = Math.min(c1.open, c1.close) - c1.low;
  const bull1 = c1.close > c1.open;
  const bear1 = c1.close < c1.open;

  const body2 = Math.abs(c2.close - c2.open);
  const range2 = Math.max(1e-6, c2.high - c2.low);
  const bull2 = c2.close > c2.open;
  const bear2 = c2.close < c2.open;

  const bull3 = c3.close > c3.open;
  const bear3 = c3.close < c3.open;

  // Three White Soldiers / Three Black Crows
  if (bull1 && bull2 && bull3 && c1.close > c2.close && c2.close > c3.close && body1 > range1 * 0.45) {
    return { timeframe, pattern: 'Three White Soldiers', bias: 'BULLISH', strength: 3 };
  }
  if (bear1 && bear2 && bear3 && c1.close < c2.close && c2.close < c3.close && body1 > range1 * 0.45) {
    return { timeframe, pattern: 'Three Black Crows', bias: 'BEARISH', strength: 3 };
  }

  // Morning Star / Evening Star
  if (
    bear3 &&
    body2 <= range2 * 0.35 &&
    bull1 &&
    c1.close > (c3.open + c3.close) / 2
  ) {
    return { timeframe, pattern: 'Morning Star Reversal', bias: 'BULLISH', strength: 3 };
  }
  if (
    bull3 &&
    body2 <= range2 * 0.35 &&
    bear1 &&
    c1.close < (c3.open + c3.close) / 2
  ) {
    return { timeframe, pattern: 'Evening Star Reversal', bias: 'BEARISH', strength: 3 };
  }

  // Bullish / Bearish Engulfing
  if (bear2 && bull1 && c1.close >= c2.open && c1.open <= c2.close && body1 > body2 * 0.9) {
    return { timeframe, pattern: 'Bullish Engulfing', bias: 'BULLISH', strength: 3 };
  }
  if (bull2 && bear1 && c1.open >= c2.close && c1.close <= c2.open && body1 > body2 * 0.9) {
    return { timeframe, pattern: 'Bearish Engulfing', bias: 'BEARISH', strength: 3 };
  }

  // Hammer / Shooting Star Pin Bars
  if (lowerWick1 >= body1 * 2.0 && upperWick1 <= range1 * 0.25 && body1 > 0) {
    return {
      timeframe,
      pattern: bull1 ? 'Bullish Hammer Pin Bar' : 'Hammer Demand Wick',
      bias: 'BULLISH',
      strength: 2,
    };
  }
  if (upperWick1 >= body1 * 2.0 && lowerWick1 <= range1 * 0.25 && body1 > 0) {
    return {
      timeframe,
      pattern: bear1 ? 'Bearish Shooting Star' : 'Upper Supply Rejection',
      bias: 'BEARISH',
      strength: 2,
    };
  }

  // Marubozu Strong Momentum Candle
  if (body1 >= range1 * 0.78) {
    return {
      timeframe,
      pattern: bull1 ? 'Bullish Marubozu' : 'Bearish Marubozu',
      bias: bull1 ? 'BULLISH' : 'BEARISH',
      strength: 2,
    };
  }

  // Inside Bar Breakout / Breakdown
  if (c2.high <= c3.high && c2.low >= c3.low) {
    if (c1.close > c3.high) {
      return { timeframe, pattern: 'Inside Bar Breakout', bias: 'BULLISH', strength: 2 };
    }
    if (c1.close < c3.low) {
      return { timeframe, pattern: 'Inside Bar Breakdown', bias: 'BEARISH', strength: 2 };
    }
  }

  // Doji
  if (body1 <= range1 * 0.14) {
    return { timeframe, pattern: 'Doji Indecision', bias: 'NEUTRAL', strength: 1 };
  }

  return {
    timeframe,
    pattern: bull1 ? 'Higher-Close Momentum Bar' : 'Lower-Close Supply Bar',
    bias: bull1 ? 'BULLISH' : 'BEARISH',
    strength: 1,
  };
}
