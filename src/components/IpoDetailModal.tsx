import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Flame,
  Globe,
  Layers,
  Mail,
  MapPin,
  Phone,
  PieChart,
  RefreshCw,
  Scale,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type { IpoDetailData, IpoSummaryItem } from '../shared/types';

interface IpoDetailModalProps {
  ipo: IpoSummaryItem | null;
  onClose: () => void;
}

function formatINR(val: number | null | undefined, decimals = 0): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'TBA';
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatSignedINR(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'TBA';
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
    maximumFractionDigits: Math.abs(val) < 10 && !Number.isInteger(val) ? 2 : 0,
  })}`;
}

function formatCr(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 'TBA';
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Cr`;
}

function formatInt(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return Math.round(val).toLocaleString('en-IN');
}

function formatRatio(val: number | null | undefined, suffix = ''): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return `${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}${suffix}`;
}

function formatReadableDate(iso?: string | null): string {
  if (!iso) return 'TBA';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatPriceRange(item: Pick<IpoSummaryItem, 'minPrice' | 'maxPrice' | 'issuePrice'>): string {
  if (item.minPrice && item.maxPrice && item.minPrice !== item.maxPrice) {
    return `₹${item.minPrice.toLocaleString('en-IN')} – ₹${item.maxPrice.toLocaleString('en-IN')}`;
  }
  const single = item.issuePrice ?? item.maxPrice ?? item.minPrice;
  return single ? `₹${single.toLocaleString('en-IN')}` : 'TBA';
}

function safeHref(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`;
  return null;
}

export const IpoDetailModal: React.FC<IpoDetailModalProps> = ({ ipo, onClose }) => {
  const [detail, setDetail] = useState<IpoDetailData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [logoFailed, setLogoFailed] = useState(false);

  const loadDetail = async (slugOrId: string, refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const qs = refresh ? '?refresh=1' : '';
      const res = await fetch(`/api/ipo/detail/${encodeURIComponent(slugOrId)}${qs}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to load deep IPO details from web.');
      }
      const data = (await res.json()) as IpoDetailData;
      setDetail(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch IPO details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!ipo) {
      setDetail(null);
      return;
    }
    setLogoFailed(false);
    setOpenFaqIdx(0);
    void loadDetail(ipo.id);
  }, [ipo?.id]);

  useEffect(() => {
    if (!ipo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ipo, onClose]);

  if (!ipo) return null;

  const active = detail ?? ({
    ...ipo,
    faceValue: null,
    tickSize: null,
    cutOffPrice: null,
    issueType: 'EQUITY',
    dailyStartTime: null,
    dailyEndTime: null,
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
  } satisfies IpoDetailData);

  const issueOrMax = active.issuePrice ?? active.maxPrice ?? active.minPrice;
  const listingGainPerShare =
    active.listingPrice !== null && issueOrMax ? active.listingPrice - issueOrMax : null;
  const listingGainPerLot =
    listingGainPerShare !== null && active.lotSize ? listingGainPerShare * active.lotSize : null;

  const yearlyKeys = Array.from(
    new Set(active.financials.flatMap((f) => Object.keys(f.yearly || {})))
  ).sort();

  const listingGroupsDisplay =
    active.listingGroups && active.listingGroups.length > 0
      ? active.listingGroups
      : active.exchanges;

  const statusBadge =
    active.phase === 'ONGOING'
      ? {
          label: 'ONGOING · LIVE BIDDING OPEN',
          cls: 'bg-emerald-600 text-white',
        }
      : active.phase === 'UPCOMING'
      ? {
          label: active.isPreApply ? 'UPCOMING · PRE-APPLY OPEN' : 'UPCOMING IPO',
          cls: 'bg-blue-600 text-white',
        }
      : active.isListed
      ? {
          label: 'LAUNCHED & LISTED',
          cls: 'bg-indigo-600 text-white',
        }
      : {
          label: 'CLOSED · ALLOTMENT / LISTING PENDING',
          cls: 'bg-amber-600 text-white',
        };

  const val = active.valuations;
  const appStats = active.applicationStats;
  const sh = active.shareholding;
  const reg = active.registrarDetails;
  const comp = active.companyContact;
  const peers = active.peersComparison ?? [];
  const leadManagers = active.leadManagersList ?? [];
  const lotDetails = active.lotSizeDetails ?? [];
  const finStatements = active.financialStatements ?? [];
  const finPeriods = active.financialPeriods ?? [];

  const companyWebsiteHref = safeHref(comp?.website);
  const registrarWebsiteHref = safeHref(reg?.website || active.rtaLink);
  const allotmentHref = safeHref(reg?.allotmentUrl || active.rtaLink);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl max-h-[93vh] bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#111827] flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            {active.logoUrl && !logoFailed ? (
              <img
                src={active.logoUrl}
                alt={active.companyShortName}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-11 h-11 rounded-xl object-contain bg-white p-1 border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0">
                {active.symbol.slice(0, 4)}
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  {active.companyName}
                </h2>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {active.boardType}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                <span className="font-semibold text-blue-600 dark:text-blue-400">
                  {active.symbol}
                </span>
                {active.sector && <span className="font-sans">Sector: {active.sector}</span>}
                {active.isin && <span>ISIN: {active.isin}</span>}
                {active.bseScripCode && <span>BSE: {active.bseScripCode}</span>}
                {active.nseScripCode && <span>NSE: {active.nseScripCode}</span>}
                <span className="font-sans text-slate-700 dark:text-slate-300 font-medium">
                  Listing Groups: {listingGroupsDisplay.join(' / ') || 'NSE / BSE'}
                </span>
              </div>
              {active.bannerText && (
                <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {active.bannerText}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDetail(ipo.id, true)}
              disabled={loading}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync Live Prospectus</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close IPO Details"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {loading && !detail && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-700 dark:text-blue-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>
                Fetching live RHP financials, valuations (ROE/ROCE/P-BV), lot tiers, investor applications, peers, promoters &amp; registrar contacts...
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* 1. Core Financial & Issue Size Matrix */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {active.issuePrice ? 'Issue / Cutoff Price' : 'Price Band'}
              </div>
              <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                {formatPriceRange(active)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {active.pricingMethod || 'Bookbuilding'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Issue Size</div>
              <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                {formatCr(active.issueSizeCr)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {active.freshCapitalCr ? `Fresh ${formatCr(active.freshCapitalCr)}` : 'Main/SME Issue'}
                {active.ofsCr ? ` · OFS ${formatCr(active.ofsCr)}` : ''}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Lot Size &amp; Min Qty</div>
              <div className="text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                {active.lotSize ? `${active.lotSize} Shares` : 'TBA'}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Min Invest: {formatINR(active.minInvestmentINR)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Overall Subscription</div>
              <div className="text-sm font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 mt-1">
                {active.overallSubscription !== null ? `${active.overallSubscription.toFixed(2)}x` : 'Awaiting'}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {appStats?.totalApplicationsReported
                  ? `${formatInt(appStats.totalApplicationsReported)} Total Apps`
                  : active.subscriptionUpdatedAt
                  ? `Updated ${formatReadableDate(active.subscriptionUpdatedAt)}`
                  : 'All Investor Categories'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Listing Groups</div>
              <div className="text-xs font-bold text-slate-900 dark:text-white mt-1 leading-snug">
                {listingGroupsDisplay.join(' / ') || 'NSE / BSE'}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                FV {active.faceValue !== null ? `₹${active.faceValue}` : '₹10'} · Tick{' '}
                {active.tickSize !== null ? `₹${active.tickSize}` : '₹1'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Listing / Debut Gain</div>
              {active.listingPrice !== null ? (
                <>
                  <div
                    className={`text-sm font-mono tabular-nums font-bold mt-1 flex items-center gap-1 ${
                      (active.listingReturnPct ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {(active.listingReturnPct ?? 0) >= 0 ? (
                      <TrendingUp className="w-3.5 h-3.5" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {formatINR(active.listingPrice)} (
                      {(active.listingReturnPct ?? 0) >= 0 ? '+' : ''}
                      {(active.listingReturnPct ?? 0).toFixed(2)}%)
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {listingGainPerLot !== null
                      ? `Per Lot P&L: ${listingGainPerLot >= 0 ? '+' : ''}${formatINR(
                          listingGainPerLot
                        )}`
                      : listingGainPerShare !== null
                      ? `Per Share: ${listingGainPerShare >= 0 ? '+' : ''}${formatINR(
                          listingGainPerShare
                        )}`
                      : 'Listed Debut'}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-mono tabular-nums font-bold text-slate-700 dark:text-slate-300 mt-1">
                    {active.isListed ? 'Listed' : 'Not Listed Yet'}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Target Listing: {formatReadableDate(active.listingDate)}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 1B. Live Grey Market Premium (GMP) & Listing Estimator */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-blue-500/5 to-transparent border border-emerald-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Flame className="w-4 h-4 text-amber-500" />
                <span>Grey Market Premium (Live GMP) &amp; Listing Estimator</span>
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {active.gmpSource ? `Source: ${active.gmpSource}` : 'Grey Market Tracker'}
                {active.gmpUpdatedAt ? ` · Updated: ${active.gmpUpdatedAt}` : ''}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 font-mono tabular-nums">
              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Current IPO GMP</div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    (active.gmpINR ?? 0) > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : (active.gmpINR ?? 0) < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {active.gmpINR !== null ? formatSignedINR(active.gmpINR) : '₹0 / No Trade'}
                  {active.gmpTrend === 'UP'
                    ? ' ↑'
                    : active.gmpTrend === 'DOWN'
                    ? ' ↓'
                    : active.gmpTrend === 'FLAT'
                    ? ' →'
                    : ''}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Expected GMP Gain</div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    (active.gmpPct ?? 0) > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : (active.gmpPct ?? 0) < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {active.gmpPct !== null
                    ? `${active.gmpPct >= 0 ? '+' : ''}${active.gmpPct.toFixed(2)}%`
                    : '—'}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Est. Listing Price</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {active.estListingPriceINR !== null
                    ? formatINR(active.estListingPriceINR, active.estListingPriceINR % 1 === 0 ? 0 : 2)
                    : issueOrMax !== null
                    ? formatINR(issueOrMax)
                    : 'TBA'}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Est. Retail Lot P&amp;L</div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    (active.estLotGainINR ?? 0) > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : (active.estLotGainINR ?? 0) < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {active.estLotGainINR !== null ? formatSignedINR(active.estLotGainINR) : '—'}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">GMP Low / High &amp; Rating</div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  {active.gmpLowINR !== null && active.gmpHighINR !== null
                    ? `₹${active.gmpLowINR} ↓ / ₹${active.gmpHighINR} ↑`
                    : '—'}
                  {active.gmpRating ? ` · ${active.gmpRating}/5` : ''}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Valuations: ROE, ROCE, Debt/Equity, RoNW, PAT Margin, Price to Book Value, Market Cap */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <BarChart3 className="w-4 h-4 text-blue-500" />
                <span>Valuations &amp; Key Performance Indicators (KPI)</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {val?.periodLabel ? `As of ${val.periodLabel}` : 'Prospectus Restated Ratios'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 font-mono tabular-nums">
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">ROE</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatRatio(val?.roePct, '%')}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">ROCE</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatRatio(val?.rocePct, '%')}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Debt / Equity</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatRatio(val?.debtEquity)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">RoNW</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatRatio(val?.ronwPct, '%')}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">PAT Margin</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatRatio(val?.patMarginPct, '%')}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Price to Book (P/B)</div>
                <div className="text-sm font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                  {val?.priceToBook !== null && val?.priceToBook !== undefined
                    ? `${formatRatio(val.priceToBook)}x`
                    : '—'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-sans text-slate-500">Market Cap</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {val?.marketCapPostCr
                    ? formatCr(val.marketCapPostCr)
                    : val?.marketCapPreCr
                    ? formatCr(val.marketCapPreCr)
                    : 'TBA'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-mono tabular-nums">
              <div>
                <span className="font-sans text-slate-500">EPS Pre / Post: </span>
                <strong className="text-slate-900 dark:text-white">
                  {val?.epsPre !== null && val?.epsPre !== undefined ? `₹${val.epsPre}` : '—'} /{' '}
                  {val?.epsPost !== null && val?.epsPost !== undefined ? `₹${val.epsPost}` : '—'}
                </strong>
              </div>
              <div>
                <span className="font-sans text-slate-500">P/E Pre / Post: </span>
                <strong className="text-slate-900 dark:text-white">
                  {val?.pePre !== null && val?.pePre !== undefined ? `${val.pePre}x` : '—'} /{' '}
                  {val?.pePost !== null && val?.pePost !== undefined ? `${val.pePost}x` : '—'}
                </strong>
              </div>
              <div>
                <span className="font-sans text-slate-500">NAV / Book Value: </span>
                <strong className="text-slate-900 dark:text-white">
                  {val?.navINR !== null && val?.navINR !== undefined ? `₹${val.navINR}` : '—'}
                </strong>
              </div>
              <div>
                <span className="font-sans text-slate-500">EBITDA Margin: </span>
                <strong className="text-slate-900 dark:text-white">
                  {formatRatio(val?.ebitdaMarginPct, '%')}
                </strong>
              </div>
              <div>
                <span className="font-sans text-slate-500">Pre-IPO MCap: </span>
                <strong className="text-slate-900 dark:text-white">
                  {val?.marketCapPreCr ? formatCr(val.marketCapPreCr) : '—'}
                </strong>
              </div>
            </div>
          </div>

          {/* 3. Retail Portion, Approx Applications (Retail / s-HNI / b-HNI) & Lot Size Details */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Retail, sHNI & bHNI Portion & Approx Applications */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Users className="w-4 h-4 text-emerald-500" />
                  <span>Retail, s-HNI &amp; b-HNI Portion &amp; Approx Applications</span>
                </div>
                {appStats?.totalApplicationsReported && (
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                    {formatInt(appStats.totalApplicationsReported)} Total Apps
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono tabular-nums">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                    Retail Portion {appStats?.retailPortionPct ? `(${appStats.retailPortionPct})` : ''}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {appStats?.retailApproxApplications !== null && appStats?.retailApproxApplications !== undefined
                      ? `~${formatInt(appStats.retailApproxApplications)} Apps`
                      : 'Awaiting Bids'}
                  </div>
                  <div className="text-[10px] font-sans text-slate-500">
                    Offered: {formatInt(appStats?.retailSharesOffered)} sh · Max Allottees:{' '}
                    {formatInt(appStats?.retailMaxAllottees)}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-[10px] font-sans font-semibold text-blue-700 dark:text-blue-400">
                    s-HNI Portion {appStats?.shniPortionPct ? `(${appStats.shniPortionPct})` : ''}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {appStats?.shniApproxApplications !== null && appStats?.shniApproxApplications !== undefined
                      ? `~${formatInt(appStats.shniApproxApplications)} Apps`
                      : 'Awaiting Bids'}
                  </div>
                  <div className="text-[10px] font-sans text-slate-500">
                    Offered: {formatInt(appStats?.shniSharesOffered)} sh · Max Allottees:{' '}
                    {formatInt(appStats?.shniMaxAllottees)}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-[10px] font-sans font-semibold text-indigo-700 dark:text-indigo-400">
                    b-HNI Portion {appStats?.bhniPortionPct ? `(${appStats.bhniPortionPct})` : ''}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {appStats?.bhniApproxApplications !== null && appStats?.bhniApproxApplications !== undefined
                      ? `~${formatInt(appStats.bhniApproxApplications)} Apps`
                      : 'Awaiting Bids'}
                  </div>
                  <div className="text-[10px] font-sans text-slate-500">
                    Offered: {formatInt(appStats?.bhniSharesOffered)} sh · Max Allottees:{' '}
                    {formatInt(appStats?.bhniMaxAllottees)}
                  </div>
                </div>
              </div>

              {/* Subscription Bars */}
              {active.subscriptionRates.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  {active.subscriptionRates.map((tier) => {
                    const rate = tier.subscriptionRate ?? 0;
                    const pctWidth = Math.min(100, Math.max(4, Math.log10(rate + 1) * 45));
                    return (
                      <div key={tier.category} className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {tier.categoryName} ({tier.category})
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {tier.subscriptionRate !== null
                              ? `${tier.subscriptionRate.toFixed(2)}x`
                              : '—'}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              tier.category.toUpperCase() === 'TOTAL'
                                ? 'bg-blue-600'
                                : rate >= 1
                                ? 'bg-emerald-500'
                                : 'bg-amber-500'
                            }`}
                            style={{ width: `${rate > 0 ? pctWidth : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Full Issue Reservation Breakdown Table */}
              {active.reservationBreakdown && active.reservationBreakdown.length > 0 && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-1.5 text-left font-medium">Category Quota</th>
                        <th className="py-1.5 text-right font-medium">Shares Offered</th>
                        <th className="py-1.5 text-right font-medium">% Issue</th>
                        <th className="py-1.5 text-right font-medium">Max Allottees</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800 font-mono tabular-nums">
                      {active.reservationBreakdown.map((r) => (
                        <tr key={r.category}>
                          <td className="py-1.5 font-sans font-medium text-slate-800 dark:text-slate-200">
                            {r.category}
                          </td>
                          <td className="py-1.5 text-right text-slate-700 dark:text-slate-300">
                            {formatInt(r.shares)}
                          </td>
                          <td className="py-1.5 text-right text-slate-600 dark:text-slate-400">
                            {r.pctOfNetIssue || r.pctOfTotalIssue || '—'}
                          </td>
                          <td className="py-1.5 text-right text-slate-700 dark:text-slate-300">
                            {formatInt(r.maxAllottees)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Lot Size Details (Retail Min/Max, sHNI Min/Max, bHNI Min) */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Lot Size Details (Retail Min, s-HNI Min, b-HNI Min)
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  1 Lot = {active.lotSize ? `${active.lotSize} Shares` : 'TBA'}
                </span>
              </div>

              {lotDetails.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 text-left font-medium">Application Tier</th>
                        <th className="py-2 text-right font-medium">Lots</th>
                        <th className="py-2 text-right font-medium">Shares</th>
                        <th className="py-2 text-right font-medium">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                      {lotDetails.map((tier) => (
                        <tr key={tier.category}>
                          <td className="py-2 font-sans font-semibold text-slate-900 dark:text-white">
                            {tier.category}
                          </td>
                          <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                            {tier.lots ?? '—'}
                          </td>
                          <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                            {formatInt(tier.shares)}
                          </td>
                          <td className="py-2 text-right font-bold text-slate-900 dark:text-white">
                            {formatINR(tier.amountINR)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 text-center">
                  Lot size schedule awaiting RHP price band announcement.
                </div>
              )}

              {active.categories.length > 0 && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 overflow-x-auto">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Exchange Bidding Categories &amp; Employee/Shareholder Discounts
                  </div>
                  <table className="w-full text-[11px]">
                    <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-1.5 text-left font-medium">Category</th>
                        <th className="py-1.5 text-right font-medium">Price Band</th>
                        <th className="py-1.5 text-right font-medium">Min Qty</th>
                        <th className="py-1.5 text-right font-medium">Min Amount</th>
                        <th className="py-1.5 text-right font-medium">Disc.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                      {active.categories.map((cat) => (
                        <tr key={cat.category}>
                          <td className="py-1.5 font-sans">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {cat.categoryLabel}
                            </div>
                            <div className="text-[10px] text-slate-500">{cat.categorySubText}</div>
                          </td>
                          <td className="py-1.5 text-right text-slate-700 dark:text-slate-300">
                            ₹{cat.minPrice}–₹{cat.maxPrice}
                          </td>
                          <td className="py-1.5 text-right text-slate-700 dark:text-slate-300">
                            {cat.minBidQuantity}
                          </td>
                          <td className="py-1.5 text-right font-semibold text-slate-900 dark:text-white">
                            {formatINR(cat.minInvestmentINR)}
                          </td>
                          <td className="py-1.5 text-right text-emerald-600 dark:text-emerald-400">
                            {cat.categoryDiscount > 0 ? `₹${cat.categoryDiscount}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* 4. Company Financials (in ₹ Cr) - Assets, Revenue, PAT, Net Worth, Reserves & Surplus, Total Borrowing */}
          {(finStatements.length > 0 && finPeriods.length > 0) ||
          (active.financials.length > 0 && yearlyKeys.length > 0) ? (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Company Restated Financials (₹ Crore — Last 3+ Years)
                </div>
                <span className="text-[11px] text-slate-500">
                  Assets · Revenue · Profit · Net Worth · Reserves &amp; Surplus · Total Borrowing
                </span>
              </div>
              <div className="overflow-x-auto">
                {finStatements.length > 0 && finPeriods.length > 0 ? (
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 text-left font-medium">Period Ended / Line Item (₹ Cr)</th>
                        {finPeriods.map((p) => (
                          <th key={p} className="py-2 text-right font-medium font-mono">
                            {p}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                      {finStatements.map((row) => (
                        <tr key={row.metric}>
                          <td className="py-2 font-sans font-semibold text-slate-900 dark:text-white">
                            {row.metric}
                          </td>
                          {finPeriods.map((p) => {
                            const v = row.values?.[p];
                            return (
                              <td
                                key={p}
                                className={`py-2 text-right font-semibold ${
                                  /profit/i.test(row.metric) && typeof v === 'number'
                                    ? v >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {typeof v === 'number' && Number.isFinite(v)
                                  ? `₹${v.toLocaleString('en-IN', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}`
                                  : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 text-left font-medium">Financial Metric (₹ Cr)</th>
                        {yearlyKeys.map((yr) => (
                          <th key={yr} className="py-2 text-right font-medium font-mono">
                            FY {yr}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                      {active.financials.map((row) => (
                        <tr key={row.title}>
                          <td className="py-2 font-sans font-semibold text-slate-900 dark:text-white">
                            {row.title}
                          </td>
                          {yearlyKeys.map((yr) => {
                            const v = row.yearly?.[yr];
                            return (
                              <td
                                key={yr}
                                className={`py-2 text-right font-semibold ${
                                  row.title.toLowerCase().includes('profit') && typeof v === 'number'
                                    ? v >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {typeof v === 'number' && Number.isFinite(v)
                                  ? `₹${v.toLocaleString('en-IN', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}`
                                  : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : null}

          {/* 5. Peers Comparison (P/E Ratio, P/B Ratio, Market Cap, Revenue, RoNW) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Scale className="w-4 h-4 text-indigo-500" />
                <span>Listed Peers Comparison (P/B Ratio &amp; P/E Ratio)</span>
              </div>
              <span className="text-[11px] text-slate-500">
                Exchange &amp; RHP Comparable Companies
              </span>
            </div>

            {peers.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 text-left font-medium">Company / Listed Peer</th>
                      <th className="py-2 text-right font-medium">P/E Ratio</th>
                      <th className="py-2 text-right font-medium">P/B Ratio</th>
                      <th className="py-2 text-right font-medium">Market Cap (₹ Cr)</th>
                      <th className="py-2 text-right font-medium">Revenue (₹ Cr)</th>
                      <th className="py-2 text-right font-medium">RoNW / ROE</th>
                      <th className="py-2 text-right font-medium">NAV (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                    {peers.map((peer, idx) => (
                      <tr
                        key={`${peer.companyName}-${idx}`}
                        className={
                          peer.isTargetCompany ? 'bg-blue-500/5 dark:bg-blue-500/10' : undefined
                        }
                      >
                        <td className="py-2 font-sans">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {peer.companyName}
                            {peer.isTargetCompany ? ' (This IPO)' : ''}
                          </div>
                          {peer.symbol && (
                            <div className="text-[10px] font-mono text-slate-500">
                              {peer.symbol}
                            </div>
                          )}
                        </td>
                        <td className="py-2 text-right font-semibold text-slate-900 dark:text-white">
                          {peer.peRatio !== null ? `${formatRatio(peer.peRatio)}x` : '—'}
                        </td>
                        <td className="py-2 text-right font-semibold text-blue-600 dark:text-blue-400">
                          {peer.pbRatio !== null ? `${formatRatio(peer.pbRatio)}x` : '—'}
                        </td>
                        <td className="py-2 text-right text-slate-800 dark:text-slate-200">
                          {peer.marketCapCr ? formatCr(peer.marketCapCr) : '—'}
                        </td>
                        <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                          {peer.revenueCr ? formatCr(peer.revenueCr) : '—'}
                        </td>
                        <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                          {peer.ronwPct !== null
                            ? formatRatio(peer.ronwPct, '%')
                            : peer.roePct !== null
                            ? formatRatio(peer.roePct, '%')
                            : '—'}
                        </td>
                        <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                          {peer.navINR !== null ? `₹${peer.navINR}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500">
                No direct listed peers disclosed in DRHP/RHP summary yet (P/E:{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {val?.pePre ?? val?.pePost ?? 'TBA'}
                </strong>{' '}
                · P/B:{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {val?.priceToBook ?? 'TBA'}
                </strong>
                ).
              </div>
            )}
          </div>

          {/* 6. Pre-Issue & Post-Issue Shareholding Pattern + Company Promoters */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <PieChart className="w-4 h-4 text-blue-500" />
                <span>Pre-Issue &amp; Post-Issue Shareholding Pattern</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 text-left font-medium">Shareholding Category</th>
                      <th className="py-2 text-right font-medium">Pre-Issue</th>
                      <th className="py-2 text-right font-medium">Post-Issue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 font-mono tabular-nums">
                    <tr>
                      <td className="py-2 font-sans font-semibold text-slate-900 dark:text-white">
                        Promoter &amp; Promoter Group
                      </td>
                      <td className="py-2 text-right font-bold text-slate-900 dark:text-white">
                        {formatRatio(sh?.preIssuePromoterPct, '%')}
                      </td>
                      <td className="py-2 text-right font-bold text-blue-600 dark:text-blue-400">
                        {formatRatio(sh?.postIssuePromoterPct, '%')}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 font-sans font-medium text-slate-700 dark:text-slate-300">
                        Public / Institutional Investors
                      </td>
                      <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                        {formatRatio(sh?.preIssuePublicPct, '%')}
                      </td>
                      <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                        {formatRatio(sh?.postIssuePublicPct, '%')}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 font-sans font-medium text-slate-600 dark:text-slate-400">
                        Total Equity Shares
                      </td>
                      <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                        {formatInt(sh?.preIssueShares)}
                      </td>
                      <td className="py-2 text-right text-slate-700 dark:text-slate-300">
                        {formatInt(sh?.postIssueShares)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Users className="w-4 h-4 text-indigo-500" />
                <span>Company Promoters &amp; Leadership</span>
              </div>

              {active.promoters && active.promoters.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-slate-800 dark:text-slate-200 list-disc pl-4">
                  {active.promoters.map((p, idx) => (
                    <li key={`${p}-${idx}`} className="font-medium">
                      {p}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-slate-500 dark:text-slate-400">
                  {active.aboutCompany?.managingDirector
                    ? `Managing Director / Leadership: ${active.aboutCompany.managingDirector}`
                    : 'Refer to RHP Promoter Group chapter for complete individual & corporate promoter details.'}
                </div>
              )}

              {active.aboutCompany?.yearFounded && (
                <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  Year Incorporated:{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {active.aboutCompany.yearFounded}
                  </strong>
                  {active.aboutCompany?.managingDirector
                    ? ` · Leadership: ${active.aboutCompany.managingDirector}`
                    : ''}
                </div>
              )}
            </div>
          </div>

          {/* 7. Timeline + Lead Managers & Offer Structure */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Calendar className="w-4 h-4 text-blue-500" />
                <span>Complete IPO Timeline, Bidding &amp; T+1 Schedule</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Issue Open Date</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatReadableDate(active.openingDate)}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Issue Close Date</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatReadableDate(active.closingDate)}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Allotment Finalization</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatReadableDate(active.allotmentDate)}
                    {active.isAllotmentAnnounced ? ' · Announced' : ''}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Listing Date</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatReadableDate(active.listingDate)}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                <div>
                  Daily Bidding Hours:{' '}
                  <strong className="font-mono">
                    {active.dailyStartTime || '10:00 AM'} – {active.dailyEndTime || '05:00 PM'} IST
                  </strong>
                  {active.lastBidPlaceTime ? ` · Final Day Cutoff: ${active.lastBidPlaceTime}` : ''}
                </div>
                {(active.t1ModStartDate || active.t1ModEndDate) && (
                  <div>
                    T+1 Modification Window:{' '}
                    <strong className="font-mono">
                      {formatReadableDate(active.t1ModStartDate)} {active.t1ModStartTime || ''} →{' '}
                      {formatReadableDate(active.t1ModEndDate)} {active.t1ModEndTime || ''}
                    </strong>
                  </div>
                )}
                {active.applicationDetails && (
                  <div className="text-slate-500 dark:text-slate-400">
                    Eligibility: {active.applicationDetails}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Layers className="w-4 h-4 text-indigo-500" />
                <span>Lead Managers, Offer Structure &amp; Prospectus Links</span>
              </div>
              <div className="space-y-2 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Fresh Issue Capital</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {formatCr(active.freshCapitalCr)}
                    {active.freshCapitalPct !== null ? ` (${active.freshCapitalPct}%)` : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Offer for Sale (OFS)</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {active.ofsCr ? formatCr(active.ofsCr) : 'Nil / TBA'}
                    {active.ofsPct !== null ? ` (${active.ofsPct}%)` : ''}
                  </span>
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Book Running Lead Managers (BRLMs):</div>
                  {leadManagers.length > 0 ? (
                    <div className="space-y-1">
                      {leadManagers.map((lm, idx) => (
                        <div
                          key={`${lm.name}-${idx}`}
                          className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {idx + 1}. {lm.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 flex items-center gap-2">
                            {lm.phone && <span>{lm.phone}</span>}
                            {lm.website && safeHref(lm.website) && (
                              <a
                                href={safeHref(lm.website)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                Site ↗
                              </a>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {active.leadManager || 'See RHP Document'}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                {active.documentUrl && (
                  <a
                    href={active.documentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 hover:bg-blue-600/25 font-semibold inline-flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>RHP / DRHP Prospectus PDF</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {allotmentHref && (
                  <a
                    href={allotmentHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/25 font-semibold inline-flex items-center gap-1"
                  >
                    <span>Check RTA Allotment</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {active.sourceUrls.map((url, idx) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 font-medium inline-flex items-center gap-1"
                  >
                    <span>
                      {url.includes('groww')
                        ? 'Groww Source'
                        : url.includes('chittorgarh')
                        ? 'Chittorgarh Source'
                        : url.includes('investorgain')
                        ? 'InvestorGain Source'
                        : `Source ${idx + 1}`}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* 8. About Company + Issue Objects */}
          {(active.aboutCompany || (active.issueObjects && active.issueObjects.length > 0)) && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Building2 className="w-4 h-4 text-blue-500" />
                <span>About {active.companyShortName || active.companyName} &amp; Issue Objects</span>
              </div>
              {active.aboutCompany?.aboutCompany && (
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
                  {active.aboutCompany.aboutCompany}
                </p>
              )}
              {active.issueObjects && active.issueObjects.length > 0 && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Objects of the Issue
                  </div>
                  <div className="space-y-1 text-[11px]">
                    {active.issueObjects.map((obj, idx) => (
                      <div key={idx} className="flex justify-between gap-3">
                        <span className="text-slate-600 dark:text-slate-400">
                          {idx + 1}. {obj.object}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white shrink-0">
                          {obj.amountCr ? formatCr(obj.amountCr) : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 9. Know Before Investing: Strengths & Risks */}
          {(active.pros.length > 0 || active.cons.length > 0) && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Know Before Investing — Strengths &amp; Key Risks
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {active.pros.length > 0 && (
                  <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/25 space-y-2.5">
                    <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Strengths &amp; Competitive Advantages ({active.pros.length})</span>
                    </div>
                    <ul className="space-y-2 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-4">
                      {active.pros.map((pro, idx) => (
                        <li key={idx}>{pro}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {active.cons.length > 0 && (
                  <div className="p-4 rounded-xl bg-rose-500/5 border border-rose-500/25 space-y-2.5">
                    <div className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-400">
                      <ShieldAlert className="w-4 h-4" />
                      <span>Key Prospectus Risks ({active.cons.length})</span>
                    </div>
                    <ul className="space-y-2 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-4">
                      {active.cons.map((con, idx) => (
                        <li key={idx}>{con}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 10. Company Contact Details & Registrar Contact Details */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Company Contact Details */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <Building2 className="w-4 h-4 text-blue-500" />
                <span>Company Contact Details</span>
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="font-bold text-slate-900 dark:text-white">
                  {comp?.name || active.companyName}
                </div>
                {comp?.address && (
                  <div className="flex items-start gap-2 text-[11px]">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span>{comp.address}</span>
                  </div>
                )}
                {comp?.phone && (
                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a
                      href={`tel:${comp.phone.replace(/\s+/g, '')}`}
                      className="hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {comp.phone}
                    </a>
                  </div>
                )}
                {comp?.email && (
                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a
                      href={`mailto:${comp.email}`}
                      className="text-blue-600 dark:text-blue-400 hover:underline break-all"
                    >
                      {comp.email}
                    </a>
                  </div>
                )}
                {companyWebsiteHref && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a
                      href={companyWebsiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 break-all"
                    >
                      <span>{comp?.website}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}
                {!comp?.address && !comp?.phone && !comp?.email && !companyWebsiteHref && (
                  <div className="text-[11px] text-slate-500">
                    Registered office details available in the RHP / DRHP prospectus above.
                  </div>
                )}
              </div>
            </div>

            {/* Registrar Contact Details */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <FileText className="w-4 h-4 text-emerald-500" />
                <span>IPO Registrar Contact Details (RTA)</span>
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="font-bold text-slate-900 dark:text-white">
                  {reg?.name || active.registrar || 'TBA'}
                </div>
                {reg?.phone && (
                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a
                      href={`tel:${reg.phone.replace(/\s+/g, '')}`}
                      className="hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {reg.phone}
                    </a>
                  </div>
                )}
                {reg?.email && (
                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a
                      href={`mailto:${reg.email}`}
                      className="text-blue-600 dark:text-blue-400 hover:underline break-all"
                    >
                      {reg.email}
                    </a>
                  </div>
                )}
                {registrarWebsiteHref && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a
                      href={registrarWebsiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 break-all"
                    >
                      <span>{reg?.website || active.rtaLink}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}
                {!reg?.phone && !reg?.email && !registrarWebsiteHref && (
                  <div className="text-[11px] text-slate-500">
                    Registrar contact coordinates pending RTA announcement.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 11. Investor FAQs */}
          {active.faqs.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">
                IPO Frequently Asked Questions ({active.faqs.length})
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {active.faqs.map((faq, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div key={idx} className="py-2">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        className="w-full flex items-center justify-between gap-2 text-left font-medium text-slate-900 dark:text-slate-100 py-1"
                      >
                        <span>{faq.question}</span>
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        )}
                      </button>
                      {isOpen && (
                        <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          {faq.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
