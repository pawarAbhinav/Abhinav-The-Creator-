import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Globe, RefreshCw } from 'lucide-react';
import { EXCHANGE_SCHEDULES, getExchangeSessionStatus } from '../shared/marketCalendar';
import type {
  ExchangeHolidayEntry,
  ExchangeSessionStatus,
  GlobalMarketsCalendarSnapshot,
} from '../shared/types';

interface GlobalMarketsHolidayViewProps {
  snapshot: GlobalMarketsCalendarSnapshot | null;
  holidays: ExchangeHolidayEntry[];
  syncingHolidays: boolean;
  onSyncHolidays: () => Promise<void>;
  onSelectBenchmark: (symbol: string) => void;
}

type StatusFilter = 'ALL' | 'OPEN' | 'CLOSED' | 'HOLIDAY';
type ExchangeFilter = 'ALL' | 'NSE' | 'NFO' | 'BSE' | 'NSE-CDS' | 'MCX';
type HolidayScope = 'UPCOMING' | 'ALL';

function statusTextColor(sess: ExchangeSessionStatus): string {
  if (sess.status === 'OPEN' || sess.status === 'EARLY_CLOSE') {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  if (sess.status === 'HOLIDAY') {
    return 'text-rose-600 dark:text-rose-400';
  }
  if (sess.status === 'LUNCH_BREAK') {
    return 'text-amber-600 dark:text-amber-400';
  }
  return 'text-slate-500 dark:text-slate-400';
}

function formatActionLabel(entry: ExchangeHolidayEntry): string {
  if (entry.marketAction === 'CLOSED_ALL_DAY') return 'Closed All Day';
  if (entry.marketAction === 'EVENING_ONLY') {
    return `Evening Only (${entry.openTimeAMPM || '05:00 PM'} – ${entry.closeTimeAMPM || '11:30 PM'})`;
  }
  if (entry.marketAction === 'EARLY_CLOSE') {
    return `Early Close (${entry.openTimeAMPM || '09:30 AM'} – ${entry.closeTimeAMPM || '01:00 PM'})`;
  }
  return 'Public Holiday · Regular Market Hours';
}

function formatCategoryLabel(cat: ExchangeHolidayEntry['category']): string {
  if (cat === 'MARKET_HOLIDAY') return 'Market Holiday';
  if (cat === 'EARLY_CLOSE') return 'Early Close';
  if (cat === 'PARTIAL_SESSION') return 'Partial Session';
  return 'Public Holiday';
}

export const GlobalMarketsHolidayView: React.FC<GlobalMarketsHolidayViewProps> = ({
  snapshot,
  holidays,
  syncingHolidays,
  onSyncHolidays,
  onSelectBenchmark,
}) => {
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [exchangeFilter, setExchangeFilter] = useState<ExchangeFilter>('ALL');
  const [holidayScope, setHolidayScope] = useState<HolidayScope>('UPCOMING');

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const effectiveHolidays = holidays.length > 0 ? holidays : snapshot?.holidays ?? [];

  const liveSessions = useMemo(
    () =>
      EXCHANGE_SCHEDULES.map((sched) =>
        getExchangeSessionStatus(sched.exchange, nowTick, effectiveHolidays)
      ),
    [nowTick, effectiveHolidays]
  );

  const openCount = useMemo(() => liveSessions.filter((s) => s.isOpen).length, [liveSessions]);
  const closedCount = liveSessions.length - openCount;

  const activeHolidayCountries = useMemo(() => {
    const byKey = new Map<
      string,
      {
        country: string;
        countryCode: string;
        holiday: ExchangeHolidayEntry;
        exchanges: string[];
        localDate: string;
      }
    >();
    for (const s of liveSessions) {
      if (!s.activeHoliday) continue;
      const key = `${s.countryCode}|${s.activeHoliday.date}|${s.activeHoliday.name}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.exchanges.includes(s.exchange)) {
          existing.exchanges.push(s.exchange);
        }
      } else {
        byKey.set(key, {
          country: s.country,
          countryCode: s.countryCode,
          holiday: s.activeHoliday,
          exchanges: [s.exchange],
          localDate: s.localDate,
        });
      }
    }
    return Array.from(byKey.values());
  }, [liveSessions]);

  const holidayMarketsTodayCount = useMemo(
    () =>
      liveSessions.filter(
        (s) =>
          s.activeHoliday !== null &&
          (s.status === 'HOLIDAY' || s.activeHoliday.marketAction !== 'OPEN_REGULAR')
      ).length,
    [liveSessions]
  );

  const todayISOGlobal = useMemo(() => nowTick.toISOString().slice(0, 10), [nowTick]);

  const upcomingHolidaysCount = useMemo(
    () => effectiveHolidays.filter((h) => h.date >= todayISOGlobal).length,
    [effectiveHolidays, todayISOGlobal]
  );

  const filteredSessions = useMemo(() => {
    return liveSessions.filter((s) => {
      if (exchangeFilter !== 'ALL' && s.exchange !== exchangeFilter) return false;
      if (statusFilter === 'OPEN' && !s.isOpen) return false;
      if (statusFilter === 'CLOSED' && s.isOpen) return false;
      if (statusFilter === 'HOLIDAY' && !s.activeHoliday) return false;
      return true;
    });
  }, [liveSessions, exchangeFilter, statusFilter]);

  const filteredHolidays = useMemo(() => {
    return effectiveHolidays.filter((h) => {
      if (exchangeFilter !== 'ALL' && !h.exchanges.includes(exchangeFilter)) return false;
      if (holidayScope === 'UPCOMING' && h.date < todayISOGlobal) return false;
      return true;
    });
  }, [effectiveHolidays, exchangeFilter, holidayScope, todayISOGlobal]);

  return (
    <div className="space-y-4">
      {/* Header & Sync Bar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Indian Stock, F&amp;O, Currency &amp; Commodity Exchanges — Live IST Hours &amp; Holiday Calendar
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time open/closed Indian market status synced with NSE, NFO, BSE, NSE-CDS, and MCX trading schedules &amp; official holidays.
            {snapshot?.lastHolidaySyncAt && (
              <span className="font-mono tabular-nums">
                {' '}
                · Last synced {new Date(snapshot.lastHolidaySyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onSyncHolidays}
          disabled={syncingHolidays}
          className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncingHolidays ? 'animate-spin' : ''}`} />
          <span>{syncingHolidays ? 'Syncing Holidays...' : 'Sync Holiday Calendar'}</span>
        </button>
      </div>

      {/* Active Country / Market Holiday Alert Banner */}
      {activeHolidayCountries.length > 0 && (
        <div className="bg-white dark:bg-[#111827] border border-rose-500/40 rounded-xl p-4 space-y-2">
          <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            Active Indian Exchange Holidays Today
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {activeHolidayCountries.map((item) => (
              <div
                key={`${item.countryCode}-${item.holiday.date}-${item.holiday.name}`}
                className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {item.country} ({item.countryCode}) · {item.holiday.name}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {item.localDate}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  Exchanges: <span className="font-mono">{item.exchanges.join(', ')}</span> ·{' '}
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    {formatActionLabel(item.holiday)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Exchanges Open Now</div>
          <div className="text-xl font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {openCount} / {liveSessions.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Active live trading sessions
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Exchanges Closed</div>
          <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
            {closedCount} / {liveSessions.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Off-hours, recess, or holiday
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Holiday Markets Today</div>
          <div className="text-xl font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 mt-1">
            {holidayMarketsTodayCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {activeHolidayCountries.length > 0
              ? activeHolidayCountries.map((c) => c.country).join(', ')
              : 'No closures today'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Synced Indian Holidays Ahead</div>
          <div className="text-xl font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 mt-1">
            {upcomingHolidaysCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            NSE · NFO · BSE · NSE-CDS · MCX
          </div>
        </div>
      </div>

      {/* SEBI Revised CAS & F&O Session Schedule (From Dec 7, 2026) */}
      <div className="bg-white dark:bg-[#111827] border border-blue-500/30 rounded-xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            SEBI Revised CAS &amp; F&amp;O Session Schedule (From Dec 7, 2026)
          </h3>
          <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25">
            NSE / BSE Cash &amp; F&amp;O Live Clock Synced
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-[11px]">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
              VWAP F&amp;O Settlement (3:00–3:30 PM)
            </div>
            <div className="text-slate-600 dark:text-slate-300 mt-0.5">
              Expiring stock &amp; index futures/options settle on 3:00–3:30 PM VWAP (replaces closing-auction price).
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-blue-700 dark:text-blue-400">
              10-Min Closing Auction (3:30–3:40 PM)
            </div>
            <div className="text-slate-600 dark:text-slate-300 mt-0.5 font-mono text-[10.5px]">
              3:30–3:31 Ref/Transition · 3:31–3:36 Mkt+Limit · 3:36+ Limit-Only (Random close 3:38–3:40)
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-indigo-700 dark:text-indigo-400">
              F&amp;O Cut-Offs (3:30 PM / 3:45 PM)
            </div>
            <div className="text-slate-600 dark:text-slate-300 mt-0.5">
              Expiring index F&amp;O stops at 3:30 PM; non-expiring index &amp; stock F&amp;O (incl. expiry days) run till 3:45 PM.
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-amber-700 dark:text-amber-400">
              Post-Close Session (3:50–4:00 PM)
            </div>
            <div className="text-slate-600 dark:text-slate-300 mt-0.5">
              Cash-market post-close trades execute at the final closing price between 3:50 PM and 4:00 PM IST.
            </div>
          </div>
        </div>
      </div>

      {/* Indian Exchanges Matrix */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Indian Exchange Live Session &amp; Daily AM / PM Schedule ({filteredSessions.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any Indian exchange benchmark to open its live chart and derivatives chain.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
              {(
                [
                  ['ALL', 'All'],
                  ['OPEN', 'Open Now'],
                  ['CLOSED', 'Closed'],
                  ['HOLIDAY', 'Holiday'],
                ] as [StatusFilter, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by Indian exchange"
              value={exchangeFilter}
              onChange={(e) => setExchangeFilter(e.target.value as ExchangeFilter)}
              className="h-8 px-2.5 py-0 text-xs leading-normal rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">All Indian Exchanges (5)</option>
              <option value="NSE">NSE Equities &amp; Indices</option>
              <option value="NFO">NSE F&amp;O (NFO)</option>
              <option value="BSE">BSE Equities &amp; F&amp;O</option>
              <option value="NSE-CDS">NSE Currency (CDS)</option>
              <option value="MCX">MCX Commodities</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-left font-medium">Exchange</th>
                <th className="py-2.5 px-3 text-left font-medium">Country</th>
                <th className="py-2.5 px-3 text-left font-medium">Status</th>
                <th className="py-2.5 px-3 text-left font-medium">Local Time (AM/PM)</th>
                <th className="py-2.5 px-3 text-left font-medium">Daily Regular Hours (AM/PM)</th>
                <th className="py-2.5 px-3 text-left font-medium">Today&apos;s Session & Holiday</th>
                <th className="py-2.5 px-3 text-left font-medium">Next Open / Close</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredSessions.map((sess) => (
                <tr
                  key={sess.exchange}
                  onClick={() => onSelectBenchmark(sess.benchmarkSymbol)}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {sess.exchange}{' '}
                      <span className="font-mono text-[11px] font-normal text-blue-600 dark:text-blue-400">
                        · {sess.benchmarkSymbol}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[210px]">
                      {sess.name}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {sess.country} ({sess.countryCode})
                  </td>
                  <td className={`py-2.5 px-3 font-semibold whitespace-nowrap ${statusTextColor(sess)}`}>
                    {sess.statusLabel}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    <div>
                      {sess.localTimeAMPM} {sess.tzAbbr}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {sess.localDay} · {sess.localDate}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {sess.dailyHoursAMPM}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                    <div className="font-medium">{sess.todayHoursAMPM}</div>
                    <div
                      className={`text-[11px] ${
                        sess.activeHoliday
                          ? 'text-rose-600 dark:text-rose-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {sess.statusReason}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {sess.nextTransitionText}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Synced Country & Exchange Holiday Calendar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Synced Indian Exchange &amp; Public Holiday Calendar ({filteredHolidays.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Includes official NSE, NFO, BSE, NSE-CDS &amp; MCX closures, evening-only bullion sessions, and national public holidays.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter holidays by Indian exchange"
              value={exchangeFilter}
              onChange={(e) => setExchangeFilter(e.target.value as ExchangeFilter)}
              className="h-8 px-2.5 py-0 text-xs leading-normal rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">All Indian Exchanges</option>
              <option value="NSE">NSE</option>
              <option value="NFO">NFO</option>
              <option value="BSE">BSE</option>
              <option value="NSE-CDS">NSE-CDS</option>
              <option value="MCX">MCX</option>
            </select>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setHolidayScope('UPCOMING')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  holidayScope === 'UPCOMING'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Today & Upcoming
              </button>
              <button
                type="button"
                onClick={() => setHolidayScope('ALL')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  holidayScope === 'ALL'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All Synced
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-left font-medium">Date</th>
                <th className="py-2.5 px-3 text-left font-medium">Country</th>
                <th className="py-2.5 px-3 text-left font-medium">Exchanges Affected</th>
                <th className="py-2.5 px-3 text-left font-medium">Holiday Name</th>
                <th className="py-2.5 px-3 text-left font-medium">Type</th>
                <th className="py-2.5 px-3 text-left font-medium">Market Session Impact</th>
                <th className="py-2.5 px-3 text-left font-medium">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredHolidays.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500 dark:text-slate-400">
                    No holidays match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredHolidays.map((h) => {
                  const isToday = h.date === todayISOGlobal;
                  return (
                    <tr
                      key={`${h.countryCode}-${h.date}-${h.name}`}
                      className={
                        isToday
                          ? 'bg-rose-50/70 dark:bg-rose-950/20'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                        {h.date}
                        {isToday && (
                          <span className="ml-1.5 font-sans text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                            Today
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {h.country} ({h.countryCode})
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">
                        {h.exchanges.join(', ')}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">
                        {h.name}
                        {h.note && h.note !== h.name && (
                          <span className="ml-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            ({h.note})
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatCategoryLabel(h.category)}
                      </td>
                      <td
                        className={`py-2 px-3 font-medium whitespace-nowrap ${
                          h.marketAction === 'CLOSED_ALL_DAY'
                            ? 'text-rose-600 dark:text-rose-400'
                            : h.marketAction === 'OPEN_REGULAR'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatActionLabel(h)}
                      </td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {h.source === 'PUBLIC_HOLIDAY_API' ? 'Public Holiday API' : 'Exchange Calendar'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
