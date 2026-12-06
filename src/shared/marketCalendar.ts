import type {
  ExchangeHolidayEntry,
  ExchangeScheduleConfig,
  ExchangeSessionStatus,
} from './types';

export const EXCHANGE_SCHEDULES: ExchangeScheduleConfig[] = [
  {
    exchange: 'NSE',
    name: 'National Stock Exchange of India',
    country: 'India',
    countryCode: 'IN',
    region: 'India',
    timeZone: 'Asia/Kolkata',
    tzAbbr: 'IST',
    dailyHoursAMPM: '09:15 AM – 03:30 PM IST',
    openMinutes: 9 * 60 + 15,
    closeMinutes: 15 * 60 + 30,
    benchmarkSymbol: 'NIFTY50',
  },
  {
    exchange: 'NFO',
    name: 'NSE Equity & Index F&O',
    country: 'India',
    countryCode: 'IN',
    region: 'India',
    timeZone: 'Asia/Kolkata',
    tzAbbr: 'IST',
    dailyHoursAMPM: '09:15 AM – 03:30 PM IST',
    openMinutes: 9 * 60 + 15,
    closeMinutes: 15 * 60 + 30,
    benchmarkSymbol: 'NIFTY_FUT',
  },
  {
    exchange: 'BSE',
    name: 'Bombay Stock Exchange',
    country: 'India',
    countryCode: 'IN',
    region: 'India',
    timeZone: 'Asia/Kolkata',
    tzAbbr: 'IST',
    dailyHoursAMPM: '09:15 AM – 03:30 PM IST',
    openMinutes: 9 * 60 + 15,
    closeMinutes: 15 * 60 + 30,
    benchmarkSymbol: 'SENSEX',
  },
  {
    exchange: 'NSE-CDS',
    name: 'NSE Currency Derivatives',
    country: 'India',
    countryCode: 'IN',
    region: 'India',
    timeZone: 'Asia/Kolkata',
    tzAbbr: 'IST',
    dailyHoursAMPM: '09:00 AM – 05:00 PM IST',
    openMinutes: 9 * 60,
    closeMinutes: 17 * 60,
    benchmarkSymbol: 'USDINR',
  },
  {
    exchange: 'MCX',
    name: 'Multi Commodity Exchange of India',
    country: 'India',
    countryCode: 'IN',
    region: 'India',
    timeZone: 'Asia/Kolkata',
    tzAbbr: 'IST',
    dailyHoursAMPM: '09:00 AM – 11:30 PM IST',
    openMinutes: 9 * 60,
    closeMinutes: 23 * 60 + 30,
    benchmarkSymbol: 'MCXGOLD',
  },
];

export const BASE_EXCHANGE_HOLIDAYS: ExchangeHolidayEntry[] = [
  // INDIA (NSE, NFO, BSE, NSE-CDS, MCX) — 2026 & 2027 Official Exchange & National Holidays
  {
    id: 'IN-2026-11-10',
    date: '2026-11-10',
    name: 'Diwali Balipratipada',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS'],
    category: 'MARKET_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'Closed all day across Equity, F&O & Currency',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2026-11-24-EQ',
    date: '2026-11-24',
    name: 'Prakash Gurpurb Sri Guru Nanak Dev',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'Indian Equity, F&O & Currency markets closed all day',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2026-11-24-MCX',
    date: '2026-11-24',
    name: 'Prakash Gurpurb Sri Guru Nanak Dev (MCX Evening Only)',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['MCX'],
    category: 'PARTIAL_SESSION',
    marketAction: 'EVENING_ONLY',
    openTimeAMPM: '05:00 PM',
    closeTimeAMPM: '11:30 PM',
    note: 'Morning session closed (09:00 AM–05:00 PM IST); Evening session open 05:00 PM–11:30 PM IST',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2026-12-25',
    date: '2026-12-25',
    name: 'Christmas Day',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'All Indian Equity, F&O, Currency & Commodity exchanges closed',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-01-26',
    date: '2027-01-26',
    name: 'Republic Day',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'National Holiday · All Indian exchanges closed',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-03-06',
    date: '2027-03-06',
    name: 'Mahashivratri',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'Weekend / Public Holiday',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-03-22',
    date: '2027-03-22',
    name: 'Holi (Dhulivandan)',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'Indian Equity & F&O closed all day',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-03-26',
    date: '2027-03-26',
    name: 'Good Friday',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'All Indian exchanges closed',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-04-14',
    date: '2027-04-14',
    name: 'Dr. Baba Saheb Ambedkar Jayanti',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'Indian Equity, F&O & Currency closed all day',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-05-01',
    date: '2027-05-01',
    name: 'Maharashtra Day',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'State & Exchange Holiday (Saturday)',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-08-15',
    date: '2027-08-15',
    name: 'Independence Day',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'National Holiday (Sunday)',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-10-02',
    date: '2027-10-02',
    name: 'Mahatma Gandhi Jayanti',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'National Holiday · All Indian exchanges closed',
    source: 'EXCHANGE_CALENDAR',
  },
  {
    id: 'IN-2027-12-25',
    date: '2027-12-25',
    name: 'Christmas Day',
    country: 'India',
    countryCode: 'IN',
    exchanges: ['NSE', 'NFO', 'BSE', 'NSE-CDS', 'MCX'],
    category: 'PUBLIC_HOLIDAY',
    marketAction: 'CLOSED_ALL_DAY',
    note: 'All Indian exchanges closed',
    source: 'EXCHANGE_CALENDAR',
  },
];

export const COUNTRY_TO_PRIMARY_EXCHANGES: Record<
  string,
  { country: string; exchanges: string[]; nonClosingKeywords?: string[] }
> = {};

export function mergeHolidayCalendars(
  base: ExchangeHolidayEntry[],
  incoming: ExchangeHolidayEntry[]
): ExchangeHolidayEntry[] {
  const map = new Map<string, ExchangeHolidayEntry>();
  for (const h of base) {
    const key = `${h.countryCode}|${h.date}|${h.exchanges.slice().sort().join(',')}`;
    map.set(key, h);
  }
  for (const h of incoming) {
    const exactMatch = base.find(
      (b) =>
        b.countryCode === h.countryCode &&
        b.date === h.date &&
        b.exchanges.some((ex) => h.exchanges.includes(ex))
    );
    if (exactMatch) continue;
    const key = `${h.countryCode}|${h.date}|${h.exchanges.slice().sort().join(',')}`;
    if (!map.has(key)) {
      map.set(key, h);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function getExchangeHolidaySet(
  exchange: string,
  holidays: ExchangeHolidayEntry[] = BASE_EXCHANGE_HOLIDAYS
): Set<string> {
  const ex = exchange.toUpperCase();
  const dates = new Set<string>();
  for (const h of holidays) {
    if (h.exchanges.includes(ex) && h.marketAction === 'CLOSED_ALL_DAY') {
      dates.add(h.date);
    }
  }
  return dates;
}

export function formatMinutesToAMPM(totalMinutes: number, tzAbbr?: string): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const m = norm % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hh = String(h12).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return tzAbbr ? `${hh}:${mm} ${period} ${tzAbbr}` : `${hh}:${mm} ${period}`;
}

export function parseAMPMToMinutes(timeStr: string): number | null {
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const period = m[3].toUpperCase();
  if (period === 'AM' && hh === 12) hh = 0;
  if (period === 'PM' && hh !== 12) hh += 12;
  return hh * 60 + mm;
}

function getZonedClockParts(
  timeZone: string,
  now: Date
): {
  localDate: string;
  weekday: string;
  minutes: number;
  localTimeAMPM: string;
  tzAbbr: string;
} {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = dateParts.find((p) => p.type === 'year')?.value ?? '2026';
  const mo = dateParts.find((p) => p.type === 'month')?.value ?? '01';
  const da = dateParts.find((p) => p.type === 'day')?.value ?? '01';
  const localDate = `${y}-${mo}-${da}`;

  const timeParts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).formatToParts(now);

  const weekday = timeParts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour24 = Number(timeParts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(timeParts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(timeParts.find((p) => p.type === 'second')?.value ?? '0');
  const tzName = timeParts.find((p) => p.type === 'timeZoneName')?.value ?? '';

  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const localTimeAMPM = `${String(hour12).padStart(2, '0')}:${String(minute).padStart(
    2,
    '0'
  )}:${String(second).padStart(2, '0')} ${period}`;

  return {
    localDate,
    weekday,
    minutes: hour24 * 60 + minute,
    localTimeAMPM,
    tzAbbr: tzName,
  };
}

function formatCountdown(deltaMinutes: number): string {
  const mins = Math.max(1, Math.round(deltaMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function findScheduleForExchange(exchange: string): ExchangeScheduleConfig {
  const ex = exchange.toUpperCase();
  return (
    EXCHANGE_SCHEDULES.find((s) => s.exchange.toUpperCase() === ex) ||
    EXCHANGE_SCHEDULES[0]
  );
}

export function getExchangeSessionStatus(
  exchange: string,
  now: Date = new Date(),
  holidays: ExchangeHolidayEntry[] = BASE_EXCHANGE_HOLIDAYS
): ExchangeSessionStatus {
  const cfg = findScheduleForExchange(exchange);
  const clock = getZonedClockParts(cfg.timeZone, now);
  const effectiveTz = cfg.tzAbbr;

  const matchingHoliday =
    holidays.find(
      (h) => h.date === clock.localDate && h.exchanges.includes(cfg.exchange)
    ) ||
    holidays.find(
      (h) =>
        h.date === clock.localDate &&
        h.countryCode === cfg.countryCode &&
        h.marketAction === 'OPEN_REGULAR'
    ) ||
    null;

  // Globex 24h Commodity / Index Futures (CME, COMEX, NYMEX, ICE)
  if (cfg.is24hGlobex) {
    const isSat = clock.weekday === 'Sat';
    const isFriClosed = clock.weekday === 'Fri' && clock.minutes >= cfg.closeMinutes;
    const isSunPreOpen = clock.weekday === 'Sun' && clock.minutes < cfg.openMinutes;

    if (matchingHoliday && matchingHoliday.marketAction === 'CLOSED_ALL_DAY') {
      return {
        exchange: cfg.exchange,
        name: cfg.name,
        country: cfg.country,
        countryCode: cfg.countryCode,
        region: cfg.region,
        timeZone: cfg.timeZone,
        tzAbbr: effectiveTz,
        localDate: clock.localDate,
        localTimeAMPM: clock.localTimeAMPM,
        localDay: clock.weekday,
        dailyHoursAMPM: cfg.dailyHoursAMPM,
        todayHoursAMPM: 'Closed All Day (Holiday)',
        isOpen: false,
        status: 'HOLIDAY',
        statusLabel: 'Holiday Closed',
        statusReason: `${matchingHoliday.name} (${matchingHoliday.country})`,
        nextTransitionText: 'Reopens next trading session at 06:00 PM ET',
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
      };
    }

    if (isSat || isFriClosed || isSunPreOpen) {
      return {
        exchange: cfg.exchange,
        name: cfg.name,
        country: cfg.country,
        countryCode: cfg.countryCode,
        region: cfg.region,
        timeZone: cfg.timeZone,
        tzAbbr: effectiveTz,
        localDate: clock.localDate,
        localTimeAMPM: clock.localTimeAMPM,
        localDay: clock.weekday,
        dailyHoursAMPM: cfg.dailyHoursAMPM,
        todayHoursAMPM: isSat ? 'Closed (Weekend)' : cfg.dailyHoursAMPM,
        isOpen: false,
        status: 'WEEKEND',
        statusLabel: 'Weekend Closed',
        statusReason: 'Weekend settlement recess',
        nextTransitionText: `Opens Sun ${formatMinutesToAMPM(cfg.openMinutes, effectiveTz)}`,
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
      };
    }

    // Early Close Holiday on Globex (e.g. Thanksgiving 1:00 PM ET halt)
    if (
      matchingHoliday &&
      matchingHoliday.marketAction === 'EARLY_CLOSE' &&
      matchingHoliday.closeTimeAMPM
    ) {
      const earlyCloseMins = parseAMPMToMinutes(matchingHoliday.closeTimeAMPM) ?? 13 * 60;
      const inHalt = clock.minutes >= earlyCloseMins && clock.minutes < cfg.openMinutes;
      if (inHalt) {
        return {
          exchange: cfg.exchange,
          name: cfg.name,
          country: cfg.country,
          countryCode: cfg.countryCode,
          region: cfg.region,
          timeZone: cfg.timeZone,
          tzAbbr: effectiveTz,
          localDate: clock.localDate,
          localTimeAMPM: clock.localTimeAMPM,
          localDay: clock.weekday,
          dailyHoursAMPM: cfg.dailyHoursAMPM,
          todayHoursAMPM: `Early Halt ${matchingHoliday.closeTimeAMPM} ${effectiveTz}`,
          isOpen: false,
          status: 'HOLIDAY',
          statusLabel: 'Holiday Halt',
          statusReason: `${matchingHoliday.name} · Early Halt`,
          nextTransitionText: `Reopens at ${formatMinutesToAMPM(cfg.openMinutes, effectiveTz)} (${formatCountdown(
            cfg.openMinutes - clock.minutes
          )})`,
          activeHoliday: matchingHoliday,
          benchmarkSymbol: cfg.benchmarkSymbol,
        };
      }
      return {
        exchange: cfg.exchange,
        name: cfg.name,
        country: cfg.country,
        countryCode: cfg.countryCode,
        region: cfg.region,
        timeZone: cfg.timeZone,
        tzAbbr: effectiveTz,
        localDate: clock.localDate,
        localTimeAMPM: clock.localTimeAMPM,
        localDay: clock.weekday,
        dailyHoursAMPM: cfg.dailyHoursAMPM,
        todayHoursAMPM: `06:00 PM – ${matchingHoliday.closeTimeAMPM} ${effectiveTz} (Early Halt)`,
        isOpen: true,
        status: 'EARLY_CLOSE',
        statusLabel: 'Open (Early Close)',
        statusReason: `${matchingHoliday.name} · Early halt ${matchingHoliday.closeTimeAMPM}`,
        nextTransitionText:
          clock.minutes < earlyCloseMins
            ? `Halts at ${matchingHoliday.closeTimeAMPM} ${effectiveTz} (${formatCountdown(
                earlyCloseMins - clock.minutes
              )})`
            : `Regular Globex overnight session`,
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
      };
    }

    // Daily Globex maintenance break (e.g., 5:00 PM - 6:00 PM ET for CME/COMEX/NYMEX)
    if (clock.minutes >= cfg.closeMinutes && clock.minutes < cfg.openMinutes) {
      return {
        exchange: cfg.exchange,
        name: cfg.name,
        country: cfg.country,
        countryCode: cfg.countryCode,
        region: cfg.region,
        timeZone: cfg.timeZone,
        tzAbbr: effectiveTz,
        localDate: clock.localDate,
        localTimeAMPM: clock.localTimeAMPM,
        localDay: clock.weekday,
        dailyHoursAMPM: cfg.dailyHoursAMPM,
        todayHoursAMPM: cfg.dailyHoursAMPM,
        isOpen: false,
        status: 'CLOSED',
        statusLabel: 'Daily Break',
        statusReason: `Daily clearing maintenance (${formatMinutesToAMPM(
          cfg.closeMinutes
        )} – ${formatMinutesToAMPM(cfg.openMinutes, effectiveTz)})`,
        nextTransitionText: `Reopens at ${formatMinutesToAMPM(
          cfg.openMinutes,
          effectiveTz
        )} (${formatCountdown(cfg.openMinutes - clock.minutes)})`,
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
      };
    }

    const minsToBreak =
      clock.minutes < cfg.closeMinutes
        ? cfg.closeMinutes - clock.minutes
        : 1440 - clock.minutes + cfg.closeMinutes;

    return {
      exchange: cfg.exchange,
      name: cfg.name,
      country: cfg.country,
      countryCode: cfg.countryCode,
      region: cfg.region,
      timeZone: cfg.timeZone,
      tzAbbr: effectiveTz,
      localDate: clock.localDate,
      localTimeAMPM: clock.localTimeAMPM,
      localDay: clock.weekday,
      dailyHoursAMPM: cfg.dailyHoursAMPM,
      todayHoursAMPM: cfg.dailyHoursAMPM,
      isOpen: true,
      status: 'OPEN',
      statusLabel: 'Open',
      statusReason: 'Globex Electronic Session Active',
      nextTransitionText: `Break at ${formatMinutesToAMPM(
        cfg.closeMinutes,
        effectiveTz
      )} (${formatCountdown(minsToBreak)})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
    };
  }

  // Standard Cash / Equity / Derivative Exchanges (Mon - Fri)
  const isWeekend = clock.weekday === 'Sat' || clock.weekday === 'Sun';
  if (isWeekend) {
    return {
      exchange: cfg.exchange,
      name: cfg.name,
      country: cfg.country,
      countryCode: cfg.countryCode,
      region: cfg.region,
      timeZone: cfg.timeZone,
      tzAbbr: effectiveTz,
      localDate: clock.localDate,
      localTimeAMPM: clock.localTimeAMPM,
      localDay: clock.weekday,
      dailyHoursAMPM: cfg.dailyHoursAMPM,
      todayHoursAMPM: 'Closed (Weekend)',
      isOpen: false,
      status: 'WEEKEND',
      statusLabel: 'Weekend Closed',
      statusReason: 'Weekend market closure',
      nextTransitionText: `Opens Mon at ${formatMinutesToAMPM(cfg.openMinutes, effectiveTz)}`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
    };
  }

  // Holiday Check (Full day or Partial session like MCX Evening-Only)
  if (matchingHoliday && matchingHoliday.marketAction === 'CLOSED_ALL_DAY') {
    return {
      exchange: cfg.exchange,
      name: cfg.name,
      country: cfg.country,
      countryCode: cfg.countryCode,
      region: cfg.region,
      timeZone: cfg.timeZone,
      tzAbbr: effectiveTz,
      localDate: clock.localDate,
      localTimeAMPM: clock.localTimeAMPM,
      localDay: clock.weekday,
      dailyHoursAMPM: cfg.dailyHoursAMPM,
      todayHoursAMPM: 'Closed All Day (Holiday)',
      isOpen: false,
      status: 'HOLIDAY',
      statusLabel: 'Holiday Closed',
      statusReason: `${matchingHoliday.name} (${matchingHoliday.country} Holiday)`,
      nextTransitionText: `Regular hours resume next business day (${formatMinutesToAMPM(
        cfg.openMinutes,
        effectiveTz
      )})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
    };
  }

  let effectiveOpen = cfg.openMinutes;
  let effectiveClose = cfg.closeMinutes;
  let todayHoursAMPM = cfg.dailyHoursAMPM;
  let holidaySessionTag = '';

  if (matchingHoliday && matchingHoliday.marketAction === 'EVENING_ONLY') {
    effectiveOpen = parseAMPMToMinutes(matchingHoliday.openTimeAMPM || '05:00 PM') ?? 17 * 60;
    effectiveClose = parseAMPMToMinutes(matchingHoliday.closeTimeAMPM || '11:30 PM') ?? 23 * 60 + 30;
    todayHoursAMPM = `${formatMinutesToAMPM(effectiveOpen)} – ${formatMinutesToAMPM(
      effectiveClose,
      effectiveTz
    )} (Evening Only)`;
    holidaySessionTag = `${matchingHoliday.name} · Morning Session Closed`;
  } else if (matchingHoliday && matchingHoliday.marketAction === 'EARLY_CLOSE') {
    effectiveOpen = parseAMPMToMinutes(matchingHoliday.openTimeAMPM || '') ?? cfg.openMinutes;
    effectiveClose = parseAMPMToMinutes(matchingHoliday.closeTimeAMPM || '') ?? cfg.closeMinutes;
    todayHoursAMPM = `${formatMinutesToAMPM(effectiveOpen)} – ${formatMinutesToAMPM(
      effectiveClose,
      effectiveTz
    )} (Early Close)`;
    holidaySessionTag = `${matchingHoliday.name} · Early Close`;
  }

  // Check midday lunch break (TSE, HKEX, SSE)
  if (
    cfg.lunchBreak &&
    effectiveClose > cfg.lunchBreak.endMinutes &&
    clock.minutes >= cfg.lunchBreak.startMinutes &&
    clock.minutes < cfg.lunchBreak.endMinutes
  ) {
    return {
      exchange: cfg.exchange,
      name: cfg.name,
      country: cfg.country,
      countryCode: cfg.countryCode,
      region: cfg.region,
      timeZone: cfg.timeZone,
      tzAbbr: effectiveTz,
      localDate: clock.localDate,
      localTimeAMPM: clock.localTimeAMPM,
      localDay: clock.weekday,
      dailyHoursAMPM: cfg.dailyHoursAMPM,
      todayHoursAMPM,
      isOpen: false,
      status: 'LUNCH_BREAK',
      statusLabel: 'Midday Break',
      statusReason: `Lunch Recess (${cfg.lunchBreak.labelAMPM})`,
      nextTransitionText: `Resumes at ${formatMinutesToAMPM(
        cfg.lunchBreak.endMinutes,
        effectiveTz
      )} (${formatCountdown(cfg.lunchBreak.endMinutes - clock.minutes)})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
    };
  }

  if (clock.minutes >= effectiveOpen && clock.minutes < effectiveClose) {
    const nextBreakOrClose =
      cfg.lunchBreak && clock.minutes < cfg.lunchBreak.startMinutes
        ? cfg.lunchBreak.startMinutes
        : effectiveClose;
    const nextVerb =
      cfg.lunchBreak && clock.minutes < cfg.lunchBreak.startMinutes ? 'Lunch break' : 'Closes';

    return {
      exchange: cfg.exchange,
      name: cfg.name,
      country: cfg.country,
      countryCode: cfg.countryCode,
      region: cfg.region,
      timeZone: cfg.timeZone,
      tzAbbr: effectiveTz,
      localDate: clock.localDate,
      localTimeAMPM: clock.localTimeAMPM,
      localDay: clock.weekday,
      dailyHoursAMPM: cfg.dailyHoursAMPM,
      todayHoursAMPM,
      isOpen: true,
      status: matchingHoliday?.marketAction === 'EARLY_CLOSE' ? 'EARLY_CLOSE' : 'OPEN',
      statusLabel:
        matchingHoliday?.marketAction === 'EARLY_CLOSE' ? 'Open (Early Close)' : 'Open',
      statusReason: holidaySessionTag || 'Regular Trading Session',
      nextTransitionText: `${nextVerb} at ${formatMinutesToAMPM(
        nextBreakOrClose,
        effectiveTz
      )} (${formatCountdown(nextBreakOrClose - clock.minutes)})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
    };
  }

  if (clock.minutes < effectiveOpen) {
    return {
      exchange: cfg.exchange,
      name: cfg.name,
      country: cfg.country,
      countryCode: cfg.countryCode,
      region: cfg.region,
      timeZone: cfg.timeZone,
      tzAbbr: effectiveTz,
      localDate: clock.localDate,
      localTimeAMPM: clock.localTimeAMPM,
      localDay: clock.weekday,
      dailyHoursAMPM: cfg.dailyHoursAMPM,
      todayHoursAMPM,
      isOpen: false,
      status: matchingHoliday?.marketAction === 'EVENING_ONLY' ? 'HOLIDAY' : 'CLOSED',
      statusLabel:
        matchingHoliday?.marketAction === 'EVENING_ONLY' ? 'Holiday Morning Closed' : 'Closed',
      statusReason:
        holidaySessionTag ||
        `Pre-Market · Opens ${formatMinutesToAMPM(effectiveOpen, effectiveTz)}`,
      nextTransitionText: `Opens at ${formatMinutesToAMPM(
        effectiveOpen,
        effectiveTz
      )} (${formatCountdown(effectiveOpen - clock.minutes)})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
    };
  }

  // After market close
  return {
    exchange: cfg.exchange,
    name: cfg.name,
    country: cfg.country,
    countryCode: cfg.countryCode,
    region: cfg.region,
    timeZone: cfg.timeZone,
    tzAbbr: effectiveTz,
    localDate: clock.localDate,
    localTimeAMPM: clock.localTimeAMPM,
    localDay: clock.weekday,
    dailyHoursAMPM: cfg.dailyHoursAMPM,
    todayHoursAMPM,
    isOpen: false,
    status: 'CLOSED',
    statusLabel: 'Closed',
    statusReason:
      holidaySessionTag ||
      `After-Hours · Closed at ${formatMinutesToAMPM(effectiveClose, effectiveTz)}`,
    nextTransitionText: `Next open at ${formatMinutesToAMPM(cfg.openMinutes, effectiveTz)}`,
    activeHoliday: matchingHoliday,
    benchmarkSymbol: cfg.benchmarkSymbol,
  };
}

export function isExchangeOpenWithHolidays(
  exchange: string,
  now: Date = new Date(),
  holidays: ExchangeHolidayEntry[] = BASE_EXCHANGE_HOLIDAYS
): boolean {
  return getExchangeSessionStatus(exchange, now, holidays).isOpen;
}
