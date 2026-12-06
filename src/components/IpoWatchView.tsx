import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { IpoBoardType, IpoPhase, IpoSummaryItem, IpoWebFeedSnapshot } from '../shared/types';

function formatPriceBand(item: IpoSummaryItem): string {
  if (item.minPrice && item.maxPrice && item.minPrice !== item.maxPrice) {
    return `₹${item.minPrice.toLocaleString('en-IN')}–₹${item.maxPrice.toLocaleString('en-IN')}`;
  }
  const single = item.issuePrice ?? item.maxPrice ?? item.minPrice;
  return single ? `₹${single.toLocaleString('en-IN')}` : 'TBA';
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return 'TBA';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
}

function formatINRCompact(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'TBA';
  return `₹${val.toLocaleString('en-IN')}`;
}

function formatCrShort(val: number | null): string {
  if (val === null || !Number.isFinite(val) || val <= 0) return 'TBA';
  return `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`;
}

function formatSignedINR(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
    maximumFractionDigits: Math.abs(val) < 10 && !Number.isInteger(val) ? 2 : 0,
  })}`;
}

function gmpTrendArrow(trend: IpoSummaryItem['gmpTrend']): string {
  if (trend === 'UP') return '↑';
  if (trend === 'DOWN') return '↓';
  if (trend === 'FLAT') return '→';
  return '';
}

function deriveIpoYear(item: IpoSummaryItem): number | null {
  if (typeof item.listingYear === 'number' && Number.isFinite(item.listingYear)) {
    return item.listingYear;
  }
  const candidate = item.listingDate || item.closingDate || item.openingDate;
  if (!candidate) return null;
  const m = candidate.match(/\b(20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

const PAGE_SIZE_CARDS = 40;
const PAGE_SIZE_TABLE = 50;

interface IpoCardProps {
  item: IpoSummaryItem;
  onSelect: (ipo: IpoSummaryItem) => void;
}

const IpoCompactCard: React.FC<IpoCardProps> = ({ item, onSelect }) => {
  const hasGmp = item.gmpINR !== null && Number.isFinite(item.gmpINR);
  const gmpPositive = (item.gmpINR ?? 0) > 0;
  const gmpNegative = (item.gmpINR ?? 0) < 0;
  const ipoYear = deriveIpoYear(item);

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="w-full text-left p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
              {item.companyShortName || item.companyName}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                item.boardType === 'MAINBOARD'
                  ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300'
                  : 'bg-purple-600/15 text-purple-700 dark:text-purple-300'
              }`}
            >
              {item.boardType}
            </span>
            {ipoYear && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {ipoYear}
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {item.symbol} · {(item.listingGroups && item.listingGroups.length > 0 ? item.listingGroups : item.exchanges).join(' / ') || 'NSE / BSE'}
            {item.isin ? ` · ${item.isin}` : ''}
          </div>
          {(item.registrar || item.leadManager) && (
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {item.registrar ? `RTA: ${item.registrar}` : ''}
              {item.registrar && item.leadManager ? ' · ' : ''}
              {item.leadManager ? `LM: ${item.leadManager}` : ''}
            </div>
          )}
        </div>

        <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5 shrink-0">
          Details <ArrowUpRight className="w-3 h-3" />
        </span>
      </div>

      {/* Live GMP Highlight Strip on Every IPO Card */}
      <div
        className={`px-2.5 py-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
          gmpPositive
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
            : gmpNegative
            ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
            : 'bg-slate-100/80 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-sans font-semibold uppercase tracking-wide opacity-80">
            GMP
          </span>
          <span className="font-bold">
            {hasGmp ? formatSignedINR(item.gmpINR) : '₹0 / TBA'}
          </span>
          {hasGmp && item.gmpPct !== null && (
            <span className="text-[10px] font-semibold">
              ({item.gmpPct >= 0 ? '+' : ''}
              {item.gmpPct.toFixed(2)}%)
            </span>
          )}
          {item.gmpTrend && <span className="font-bold">{gmpTrendArrow(item.gmpTrend)}</span>}
        </div>
        <div className="text-[10px]">
          {item.estListingPriceINR !== null ? (
            <span>
              Est. ₹{item.estListingPriceINR.toLocaleString('en-IN')}
              {item.estLotGainINR !== null && item.estLotGainINR !== 0
                ? ` · Lot ${formatSignedINR(item.estLotGainINR)}`
                : ''}
            </span>
          ) : (
            <span className="opacity-75">
              {item.gmpRating ? `${item.gmpRating}/5 Rating` : 'Grey Mkt Pending'}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums pt-1 border-t border-slate-200/70 dark:border-slate-800">
        <div>
          <div className="text-[9px] font-sans text-slate-400">Price</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {formatPriceBand(item)}
          </div>
        </div>
        <div>
          <div className="text-[9px] font-sans text-slate-400">
            {item.phase === 'LISTED' ? 'Listing' : 'Lot / Min'}
          </div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {item.phase === 'LISTED' && item.listingPrice !== null
              ? `₹${item.listingPrice.toLocaleString('en-IN')}`
              : item.lotSize
              ? `${item.lotSize} sh`
              : formatCrShort(item.issueSizeCr)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[9px] font-sans text-slate-400">
            {item.phase === 'LISTED' && item.listingReturnPct !== null
              ? 'Gain'
              : item.overallSubscription !== null
              ? 'Sub'
              : 'Size'}
          </div>
          {item.phase === 'LISTED' && item.listingReturnPct !== null ? (
            <div
              className={`font-bold ${
                item.listingReturnPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {item.listingReturnPct >= 0 ? '+' : ''}
              {item.listingReturnPct.toFixed(2)}%
            </div>
          ) : item.overallSubscription !== null ? (
            <div className="font-bold text-blue-600 dark:text-blue-400">
              {item.overallSubscription.toFixed(2)}x
            </div>
          ) : (
            <div className="font-semibold text-slate-700 dark:text-slate-300">
              {formatCrShort(item.issueSizeCr)}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
        <span>
          Open {formatDateShort(item.openingDate)} · Close {formatDateShort(item.closingDate)}
        </span>
        {item.minInvestmentINR ? (
          <span className="font-mono">Min {formatINRCompact(item.minInvestmentINR)}</span>
        ) : item.listingDate ? (
          <span className="font-mono">List {formatDateShort(item.listingDate)}</span>
        ) : null}
      </div>
    </button>
  );
};

interface OverviewIpoColumnsProps {
  feed: IpoWebFeedSnapshot | null;
  loading: boolean;
  onSync: () => void;
  onSelectIpo: (ipo: IpoSummaryItem) => void;
  onOpenFullIpoPage: () => void;
}

export const OverviewIpoColumns: React.FC<OverviewIpoColumnsProps> = ({
  feed,
  loading,
  onSync,
  onSelectIpo,
  onOpenFullIpoPage,
}) => {
  const ongoing = feed?.ongoing ?? [];
  const upcoming = feed?.upcoming ?? [];
  const listed = feed?.listed ?? [];

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Rocket className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Live Web IPO Column · 2021–2026 Mainboard &amp; SME (with GMP)
            </h3>
            {feed && (
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                {feed.counts.ongoing} Open · {feed.counts.upcoming} Upcoming · {feed.counts.listed} Launched
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Synced live across 2021–2026 Mainboard &amp; SME IPOs with Grey Market Premium (GMP), est. listing price, financials &amp; RHP details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSync}
            disabled={loading}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Syncing...' : 'Sync Web IPOs'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenFullIpoPage}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
          >
            Full IPO Directory ({feed?.counts.total ?? 0})
          </button>
        </div>
      </div>

      {!feed && loading ? (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Fetching live Ongoing, Upcoming &amp; Launched IPOs from web...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Column 1: Ongoing Open IPOs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Ongoing Live IPOs ({ongoing.length})
              </span>
              <span className="text-[10px] font-normal text-slate-400">Bidding Open</span>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {ongoing.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
                  No active IPO bidding windows right now.
                </div>
              ) : (
                ongoing.slice(0, 6).map((item) => (
                  <IpoCompactCard key={item.id} item={item} onSelect={onSelectIpo} />
                ))
              )}
            </div>
          </div>

          {/* Column 2: Upcoming IPOs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-blue-700 dark:text-blue-400">
              <span>Upcoming IPOs ({upcoming.length})</span>
              <span className="text-[10px] font-normal text-slate-400">Mainboard &amp; SME</span>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {upcoming.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
                  No upcoming IPOs found.
                </div>
              ) : (
                upcoming.slice(0, 6).map((item) => (
                  <IpoCompactCard key={item.id} item={item} onSelect={onSelectIpo} />
                ))
              )}
            </div>
          </div>

          {/* Column 3: Launched & Listed IPOs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-indigo-700 dark:text-indigo-400">
              <span>Launched &amp; Listed ({listed.length})</span>
              <span className="text-[10px] font-normal text-slate-400">Issue vs Debut</span>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {listed.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
                  No listed IPO records found.
                </div>
              ) : (
                listed.slice(0, 6).map((item) => (
                  <IpoCompactCard key={item.id} item={item} onSelect={onSelectIpo} />
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

interface IpoWatchViewProps {
  feed: IpoWebFeedSnapshot | null;
  loading: boolean;
  onSync: () => void;
  onSelectIpo: (ipo: IpoSummaryItem) => void;
}

type GmpFilterMode = 'ALL' | 'POSITIVE' | 'NEGATIVE' | 'ZERO';
type IpoSortMode =
  | 'NEWEST'
  | 'HIGHEST_GMP_PCT'
  | 'HIGHEST_SUB'
  | 'HIGHEST_LIST_GAIN'
  | 'LARGEST_ISSUE';

export const IpoWatchView: React.FC<IpoWatchViewProps> = ({
  feed,
  loading,
  onSync,
  onSelectIpo,
}) => {
  const [search, setSearch] = useState('');
  const [boardFilter, setBoardFilter] = useState<'ALL' | IpoBoardType>('ALL');
  const [yearFilter, setYearFilter] = useState<'ALL' | number>('ALL');
  const [gmpFilter, setGmpFilter] = useState<GmpFilterMode>('ALL');
  const [sortBy, setSortBy] = useState<IpoSortMode>('NEWEST');
  const [viewMode, setViewMode] = useState<'COLUMNS' | 'TABLE'>('COLUMNS');
  const [phaseTab, setPhaseTab] = useState<IpoPhase>('ONGOING');
  const [cardPage, setCardPage] = useState(1);
  const [tablePage, setTablePage] = useState(1);

  const availableYears = useMemo(() => {
    const years = new Set<number>([2026, 2025, 2024, 2023, 2022, 2021]);
    const all = [...(feed?.ongoing ?? []), ...(feed?.upcoming ?? []), ...(feed?.listed ?? [])];
    for (const item of all) {
      const yr = deriveIpoYear(item);
      if (yr && yr >= 2021) years.add(yr);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [feed]);

  const filterAndSortList = (list: IpoSummaryItem[]) => {
    const filtered = list.filter((item) => {
      if (boardFilter !== 'ALL' && item.boardType !== boardFilter) return false;
      if (yearFilter !== 'ALL') {
        const yr = deriveIpoYear(item);
        if (yr !== yearFilter) return false;
      }
      if (gmpFilter !== 'ALL') {
        const gmp = item.gmpINR ?? 0;
        if (gmpFilter === 'POSITIVE' && gmp <= 0) return false;
        if (gmpFilter === 'NEGATIVE' && gmp >= 0) return false;
        if (gmpFilter === 'ZERO' && gmp !== 0) return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          item.companyName.toLowerCase().includes(q) ||
          item.symbol.toLowerCase().includes(q) ||
          (item.isin || '').toLowerCase().includes(q) ||
          (item.leadManager || '').toLowerCase().includes(q) ||
          (item.registrar || '').toLowerCase().includes(q) ||
          (item.sector || '').toLowerCase().includes(q) ||
          item.exchanges.some((ex) => ex.toLowerCase().includes(q)) ||
          (item.listingGroups || []).some((lg) => lg.toLowerCase().includes(q))
        );
      }
      return true;
    });

    const sorted = [...filtered];
    if (sortBy === 'HIGHEST_GMP_PCT') {
      sorted.sort((a, b) => (b.gmpPct ?? -9999) - (a.gmpPct ?? -9999));
    } else if (sortBy === 'HIGHEST_SUB') {
      sorted.sort((a, b) => (b.overallSubscription ?? -1) - (a.overallSubscription ?? -1));
    } else if (sortBy === 'HIGHEST_LIST_GAIN') {
      sorted.sort((a, b) => (b.listingReturnPct ?? -9999) - (a.listingReturnPct ?? -9999));
    } else if (sortBy === 'LARGEST_ISSUE') {
      sorted.sort((a, b) => (b.issueSizeCr ?? -1) - (a.issueSizeCr ?? -1));
    } else {
      sorted.sort((a, b) => {
        const da = a.listingDate || a.closingDate || a.openingDate || '';
        const db = b.listingDate || b.closingDate || b.openingDate || '';
        return db.localeCompare(da);
      });
    }
    return sorted;
  };

  const ongoing = useMemo(
    () => filterAndSortList(feed?.ongoing ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feed, boardFilter, yearFilter, gmpFilter, search, sortBy]
  );
  const upcoming = useMemo(
    () => filterAndSortList(feed?.upcoming ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feed, boardFilter, yearFilter, gmpFilter, search, sortBy]
  );
  const listed = useMemo(
    () => filterAndSortList(feed?.listed ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feed, boardFilter, yearFilter, gmpFilter, search, sortBy]
  );

  const totalCardPages = Math.max(1, Math.ceil(listed.length / PAGE_SIZE_CARDS));
  const safeCardPage = Math.min(cardPage, totalCardPages);
  const pagedListedCards = useMemo(
    () => listed.slice((safeCardPage - 1) * PAGE_SIZE_CARDS, safeCardPage * PAGE_SIZE_CARDS),
    [listed, safeCardPage]
  );

  const topGmp = useMemo(() => {
    const withGmp = [...(feed?.ongoing ?? []), ...(feed?.upcoming ?? []), ...(feed?.listed ?? [])].filter(
      (i) => typeof i.gmpPct === 'number' && Number.isFinite(i.gmpPct)
    );
    if (withGmp.length === 0) return null;
    return withGmp.reduce((best, cur) =>
      (cur.gmpPct ?? -999) > (best.gmpPct ?? -999) ? cur : best
    );
  }, [feed]);

  const topSubscribed = useMemo(() => {
    const all = [...(feed?.ongoing ?? []), ...(feed?.listed ?? [])].filter(
      (i) => typeof i.overallSubscription === 'number' && Number.isFinite(i.overallSubscription)
    );
    if (all.length === 0) return null;
    return all.reduce((best, cur) =>
      (cur.overallSubscription ?? 0) > (best.overallSubscription ?? 0) ? cur : best
    );
  }, [feed]);

  const activeTableRows =
    phaseTab === 'ONGOING' ? ongoing : phaseTab === 'UPCOMING' ? upcoming : listed;
  const totalTablePages = Math.max(1, Math.ceil(activeTableRows.length / PAGE_SIZE_TABLE));
  const safeTablePage = Math.min(tablePage, totalTablePages);
  const pagedTableRows = useMemo(
    () =>
      activeTableRows.slice(
        (safeTablePage - 1) * PAGE_SIZE_TABLE,
        safeTablePage * PAGE_SIZE_TABLE
      ),
    [activeTableRows, safeTablePage]
  );

  return (
    <div className="space-y-4">
      {/* Live Web Header & Controls */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Rocket className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                India Live Web IPO Desk (2021–2026) — Mainboard &amp; SME with GMP
              </h2>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                LIVE WEB SYNC
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Complete 2021–2026 Mainboard &amp; SME IPO database ({feed?.sources.join(' + ') || 'InvestorGain + Groww + IPOCentral + Chittorgarh'}). Click any IPO across Ongoing, Upcoming or Launched to inspect Listing Groups, Valuations, 3Y Financials, Lot Multiples, Approx Applications, Peers, Shareholding, Promoters, Strengths/Risks &amp; Contacts.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('COLUMNS')}
                className={`px-2.5 py-1.5 rounded-md font-medium flex items-center gap-1 ${
                  viewMode === 'COLUMNS'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>3-Column Board</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('TABLE')}
                className={`px-2.5 py-1.5 rounded-md font-medium flex items-center gap-1 ${
                  viewMode === 'TABLE'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Deep Ledger Table</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onSync}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Refreshing Web Data...' : 'Refresh Live Web'}</span>
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Ongoing (Open)</div>
            <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {feed?.counts.ongoing ?? 0}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Active ASBA / UPI Bidding</div>
          </div>

          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25">
            <div className="text-[11px] text-blue-700 dark:text-blue-300">Upcoming Pipeline</div>
            <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {feed?.counts.upcoming ?? 0}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">DRHP / RHP Scheduled</div>
          </div>

          <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/25">
            <div className="text-[11px] text-indigo-700 dark:text-indigo-300">Launched &amp; Listed</div>
            <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {feed?.counts.listed ?? 0}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Recent Issues &amp; Debuts</div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Mainboard / SME</div>
            <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {feed?.counts.mainboard ?? 0} / {feed?.counts.sme ?? 0}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Total {feed?.counts.total ?? 0} Issues</div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Highest Subscribed</div>
            <div className="text-sm font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 mt-1 truncate">
              {topSubscribed ? `${topSubscribed.overallSubscription?.toFixed(2)}x` : '—'}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {topSubscribed?.companyShortName || 'Awaiting feed'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Highest Live GMP</div>
            <div className="text-sm font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 mt-1 truncate">
              {topGmp
                ? `${formatSignedINR(topGmp.gmpINR)} (${(topGmp.gmpPct ?? 0) >= 0 ? '+' : ''}${(
                    topGmp.gmpPct ?? 0
                  ).toFixed(2)}%)`
                : '—'}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {topGmp?.companyShortName || 'Awaiting GMP feed'}
            </div>
          </div>
        </div>

        {/* Search, Year, GMP, Board & Sort Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCardPage(1);
                setTablePage(1);
              }}
              placeholder="Search company, symbol, ISIN, lead manager..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(['ALL', 'MAINBOARD', 'SME'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  setBoardFilter(b);
                  setCardPage(1);
                  setTablePage(1);
                }}
                className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                  boardFilter === b
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {b === 'ALL' ? 'All Boards' : b}
              </button>
            ))}

            <select
              aria-label="Filter IPO by Year"
              value={yearFilter}
              onChange={(e) => {
                const v = e.target.value;
                setYearFilter(v === 'ALL' ? 'ALL' : Number(v));
                setCardPage(1);
                setTablePage(1);
              }}
              className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Years (2021–2026)</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Year {yr}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter IPO by GMP"
              value={gmpFilter}
              onChange={(e) => {
                setGmpFilter(e.target.value as GmpFilterMode);
                setCardPage(1);
                setTablePage(1);
              }}
              className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All GMP</option>
              <option value="POSITIVE">Positive GMP (+)</option>
              <option value="NEGATIVE">Discount GMP (-)</option>
              <option value="ZERO">Flat / Zero GMP</option>
            </select>

            <select
              aria-label="Sort IPO list"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as IpoSortMode);
                setCardPage(1);
                setTablePage(1);
              }}
              className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="NEWEST">Sort: Latest Date</option>
              <option value="HIGHEST_GMP_PCT">Sort: Highest GMP %</option>
              <option value="HIGHEST_SUB">Sort: Highest Subscription</option>
              <option value="HIGHEST_LIST_GAIN">Sort: Top Listing Gain</option>
              <option value="LARGEST_ISSUE">Sort: Largest Issue Size</option>
            </select>
          </div>
        </div>
      </section>

      {/* Main Content */}
      {viewMode === 'COLUMNS' ? (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {/* Column 1: Ongoing */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2 font-semibold text-sm text-emerald-700 dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Ongoing Open IPOs ({ongoing.length})</span>
              </div>
              <span className="text-[11px] text-slate-400">Click for Deep Details</span>
            </div>
            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {ongoing.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No ongoing IPOs match your filter.
                </div>
              ) : (
                ongoing.map((item) => (
                  <IpoCompactCard key={item.id} item={item} onSelect={onSelectIpo} />
                ))
              )}
            </div>
          </div>

          {/* Column 2: Upcoming */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2 font-semibold text-sm text-blue-700 dark:text-blue-400">
                <Calendar className="w-4 h-4" />
                <span>Upcoming IPOs ({upcoming.length})</span>
              </div>
              <span className="text-[11px] text-slate-400">Pipeline &amp; Dates</span>
            </div>
            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {upcoming.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No upcoming IPOs match your filter.
                </div>
              ) : (
                upcoming.map((item) => (
                  <IpoCompactCard key={item.id} item={item} onSelect={onSelectIpo} />
                ))
              )}
            </div>
          </div>

          {/* Column 3: Launched & Listed (Paginated 2021-2026) */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm text-indigo-700 dark:text-indigo-400">
                <Sparkles className="w-4 h-4" />
                <span>Launched &amp; Listed ({listed.length})</span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span>
                  P.{safeCardPage}/{totalCardPages}
                </span>
                <button
                  type="button"
                  disabled={safeCardPage <= 1}
                  onClick={() => setCardPage((p) => Math.max(1, p - 1))}
                  className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                  aria-label="Previous listed page"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={safeCardPage >= totalCardPages}
                  onClick={() => setCardPage((p) => Math.min(totalCardPages, p + 1))}
                  className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                  aria-label="Next listed page"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {pagedListedCards.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No launched/listed IPOs match your filter.
                </div>
              ) : (
                pagedListedCards.map((item) => (
                  <IpoCompactCard key={item.id} item={item} onSelect={onSelectIpo} />
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Detailed Full-Width Ledger Table */
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              {(
                [
                  ['ONGOING', `Ongoing (${ongoing.length})`],
                  ['UPCOMING', `Upcoming (${upcoming.length})`],
                  ['LISTED', `Launched & Listed (${listed.length})`],
                ] as [IpoPhase, string][]
              ).map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setPhaseTab(p);
                    setTablePage(1);
                  }}
                  className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
                    phaseTab === p
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Showing {pagedTableRows.length} of {activeTableRows.length} issues
              </span>
              {totalTablePages > 1 && (
                <div className="inline-flex items-center gap-1 font-mono">
                  <button
                    type="button"
                    disabled={safeTablePage <= 1}
                    onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-0.5"
                  >
                    <ChevronLeft className="w-3 h-3" /> Prev
                  </button>
                  <span className="px-1.5">
                    {safeTablePage}/{totalTablePages}
                  </span>
                  <button
                    type="button"
                    disabled={safeTablePage >= totalTablePages}
                    onClick={() => setTablePage((p) => Math.min(totalTablePages, p + 1))}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-0.5"
                  >
                    Next <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[640px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 text-left font-medium">Company · Identifiers · Lead Mgr / RTA</th>
                  <th className="py-2.5 px-3 text-left font-medium">Board · Listing Groups (NSE/BSE)</th>
                  <th className="py-2.5 px-3 text-left font-medium">Open · Close · List</th>
                  <th className="py-2.5 px-3 text-right font-medium">Price / Issue</th>
                  <th className="py-2.5 px-3 text-right font-medium">Live GMP · Est. List</th>
                  <th className="py-2.5 px-3 text-right font-medium">Size (Fresh / OFS)</th>
                  <th className="py-2.5 px-3 text-right font-medium">Lot · Min ₹</th>
                  <th className="py-2.5 px-3 text-right font-medium">Sub (x)</th>
                  <th className="py-2.5 px-3 text-right font-medium">Listing &amp; Gain</th>
                  <th className="py-2.5 px-3 text-right font-medium">Links / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {pagedTableRows.map((item) => {
                  const rowYear = deriveIpoYear(item);
                  const groupLabel =
                    (item.listingGroups && item.listingGroups.length > 0
                      ? item.listingGroups
                      : item.exchanges
                    ).join(' / ') || 'NSE / BSE';
                  return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectIpo(item)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="py-2.5 px-3 font-sans">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {item.companyName}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {item.symbol}
                        {item.isin ? ` · ${item.isin}` : ''}
                        {item.bseScripCode ? ` · BSE ${item.bseScripCode}` : ''}
                      </div>
                      {(item.leadManager || item.registrar) && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                          {item.leadManager ? `LM: ${item.leadManager}` : ''}
                          {item.leadManager && item.registrar ? ' · ' : ''}
                          {item.registrar ? `RTA: ${item.registrar}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-3 font-sans whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            item.boardType === 'MAINBOARD'
                              ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300'
                              : 'bg-purple-600/15 text-purple-700 dark:text-purple-300'
                          }`}
                        >
                          {item.boardType}
                        </span>
                        {rowYear && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {rowYear}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-300 mt-0.5">
                        {groupLabel}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <div>
                        {formatDateShort(item.openingDate)} – {formatDateShort(item.closingDate)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Allot: {formatDateShort(item.allotmentDate)} · List: {formatDateShort(item.listingDate)}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatPriceBand(item)}
                      <div className="text-[10px] font-sans font-normal text-slate-400">
                        {item.pricingMethod || 'Bookbuilt'}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {item.gmpINR !== null ? (
                        <div>
                          <div
                            className={`font-bold ${
                              item.gmpINR > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : item.gmpINR < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {formatSignedINR(item.gmpINR)}{' '}
                            {item.gmpPct !== null
                              ? `(${item.gmpPct >= 0 ? '+' : ''}${item.gmpPct.toFixed(1)}%)`
                              : ''}{' '}
                            {gmpTrendArrow(item.gmpTrend)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {item.estListingPriceINR !== null
                              ? `Est ₹${item.estListingPriceINR.toLocaleString('en-IN')}`
                              : '—'}
                            {item.estLotGainINR !== null && item.estLotGainINR !== 0
                              ? ` · Lot ${formatSignedINR(item.estLotGainINR)}`
                              : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[10px] font-sans text-slate-400">₹0 / TBA</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {formatCrShort(item.issueSizeCr)}
                      </div>
                      {(item.freshCapitalCr || item.ofsCr) && (
                        <div className="text-[10px] text-slate-400">
                          {item.freshCapitalCr ? `F:₹${item.freshCapitalCr}` : ''}
                          {item.ofsCr ? ` O:₹${item.ofsCr}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="text-slate-800 dark:text-slate-200">
                        {item.lotSize ? `${item.lotSize} sh` : 'TBA'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatINRCompact(item.minInvestmentINR)}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      {item.overallSubscription !== null
                        ? `${item.overallSubscription.toFixed(2)}x`
                        : '—'}
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {item.listingPrice !== null ? (
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            ₹{item.listingPrice.toLocaleString('en-IN')}
                          </div>
                          {item.listingDayCloseINR !== null && item.listingDayCloseINR !== undefined && (
                            <div className="text-[10px] text-slate-400">
                              Close ₹{item.listingDayCloseINR.toLocaleString('en-IN')}
                            </div>
                          )}
                          {item.listingReturnPct !== null && (
                            <div
                              className={`text-[10px] font-bold inline-flex items-center gap-0.5 ${
                                item.listingReturnPct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {item.listingReturnPct >= 0 ? (
                                <TrendingUp className="w-3 h-3" />
                              ) : (
                                <TrendingDown className="w-3 h-3" />
                              )}
                              {item.listingReturnPct >= 0 ? '+' : ''}
                              {item.listingReturnPct.toFixed(2)}%
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] font-sans text-slate-400">
                          {item.listingStatus === 'CLOSED_AWAITING_LISTING'
                            ? 'Awaiting List'
                            : item.phase === 'ONGOING'
                            ? 'Open Now'
                            : 'Scheduled'}
                        </span>
                      )}
                    </td>

                    <td
                      className="py-2.5 px-3 text-right font-sans whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {item.documentUrl && (
                          <a
                            href={item.documentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="RHP / DRHP PDF"
                            className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {(item.rtaLink || item.investorgainUrl || item.ipocentralUrl) && (
                          <a
                            href={item.rtaLink || item.investorgainUrl || item.ipocentralUrl || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={item.rtaLink ? 'RTA Allotment Portal' : 'Web Source GMP & Archive'}
                            className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-600"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectIpo(item)}
                          className="px-2 py-1 rounded bg-blue-600/15 text-blue-600 dark:text-blue-400 hover:bg-blue-600/25 font-semibold text-[11px]"
                        >
                          Deep View
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
