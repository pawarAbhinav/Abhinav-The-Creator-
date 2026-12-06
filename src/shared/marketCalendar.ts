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
    dailyHoursAMPM: '09:15 AM – 03:30 PM IST (CAS 03:30–03:40 · Post 03:50–04:00)',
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
    dailyHoursAMPM: '09:15 AM – 03:45 PM IST (Expiring Idx 03:30 PM)',
    openMinutes: 9 * 60 + 15,
    closeMinutes: 15 * 60 + 45,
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
    dailyHoursAMPM: '09:15 AM – 03:30 PM IST (CAS 03:30–03:40 · Post 03:50–04:00)',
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
        cfg.exchange === 'NFO' && clock.minutes >= 15 * 60 + 30
          ? 'Open (F&O Extended)'
          : matchingHoliday?.marketAction === 'EARLY_CLOSE'
          ? 'Open (Early Close)'
          : 'Open',
      statusReason:
        holidaySessionTag ||
        (cfg.exchange === 'NFO' && clock.minutes >= 15 * 60 + 30
          ? 'Expiring Index F&O closed at 3:30 PM · Non-Expiring Index & Stock F&O active until 3:45 PM'
          : cfg.exchange === 'NFO' && clock.minutes >= 15 * 60
          ? 'F&O VWAP Expiry Settlement Window (3:00–3:30 PM VWAP active)'
          : 'Regular Trading Session'),
      nextTransitionText: `${nextVerb} at ${formatMinutesToAMPM(
        nextBreakOrClose,
        effectiveTz
      )} (${formatCountdown(nextBreakOrClose - clock.minutes)})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
      ...(cfg.exchange === 'NFO'
        ? {
            subSessionLabel:
              clock.minutes >= 15 * 60 + 30
                ? 'Extended F&O (Non-Expiring Index & Stock F&O until 3:45 PM)'
                : clock.minutes >= 15 * 60
                ? '3:00–3:30 PM Expiry VWAP Settlement Calculation Window'
                : 'Regular F&O Continuous Session',
            allowedOrderTypes: ['MARKET', 'LIMIT'] as Array<'MARKET' | 'LIMIT'>,
            settlementMethodLabel: 'Expiring F&O settles on 3:00–3:30 PM VWAP (SEBI Dec 7, 2026)',
            fnoCutoffLabel: 'Expiring Index 3:30 PM · Non-Expiring Index & Stock F&O 3:45 PM',
          }
        : cfg.exchange === 'NSE' || cfg.exchange === 'BSE'
        ? {
            subSessionLabel:
              clock.minutes >= 15 * 60
                ? 'Pre-CAS Cash Session (10-Min CAS begins at 3:30 PM)'
                : 'Regular Cash Continuous Session',
            allowedOrderTypes: ['MARKET', 'LIMIT'] as Array<'MARKET' | 'LIMIT'>,
            settlementMethodLabel: 'Closing price via 10-Min CAS (3:30–3:40 PM)',
          }
        : {}),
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

  // SEBI Revised 10-Minute Closing Auction (3:30–3:40 PM) & Post-Close Session (3:50–4:00 PM) for Cash NSE / BSE
  if (
    (cfg.exchange === 'NSE' || cfg.exchange === 'BSE') &&
    !matchingHoliday &&
    clock.minutes >= 15 * 60 + 30 &&
    clock.minutes < 16 * 60
  ) {
    if (clock.minutes < 15 * 60 + 31) {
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
        statusLabel: 'CAS Ref / Transition',
        statusReason:
          '10-Min CAS Phase 1 (3:30–3:31 PM): Reference price calculation & order transition',
        nextTransitionText: 'CAS Market & Limit orders open at 03:31 PM IST',
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
        subSessionLabel: 'CAS 3:30–3:31 PM · Ref Price & Order Transition',
        allowedOrderTypes: [],
        settlementMethodLabel: '10-Min Closing Auction (3:30–3:40 PM)',
      };
    }
    if (clock.minutes < 15 * 60 + 36) {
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
        status: 'OPEN',
        statusLabel: '10-Min CAS Open',
        statusReason:
          '10-Min CAS Phase 2 (3:31–3:36 PM): Market & Limit orders can be placed, modified or cancelled',
        nextTransitionText: `Limit-only window at 03:36 PM IST (${formatCountdown(
          15 * 60 + 36 - clock.minutes
        )})`,
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
        subSessionLabel: 'CAS 3:31–3:36 PM · Market & Limit Place/Modify/Cancel',
        allowedOrderTypes: ['MARKET', 'LIMIT'],
        settlementMethodLabel: '10-Min Closing Auction (3:30–3:40 PM)',
      };
    }
    if (clock.minutes < 15 * 60 + 40) {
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
        status: 'OPEN',
        statusLabel: 'CAS Limit-Only',
        statusReason:
          '10-Min CAS Phase 3 (3:36–3:40 PM): Limit orders ONLY · Random close between 3:38 & 3:40 PM',
        nextTransitionText: `Random close window 03:38–03:40 PM IST (${formatCountdown(
          15 * 60 + 40 - clock.minutes
        )})`,
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
        subSessionLabel: 'CAS 3:36–3:40 PM · Limit Only (Random Close 3:38–3:40 PM)',
        allowedOrderTypes: ['LIMIT'],
        settlementMethodLabel: '10-Min Closing Auction (3:30–3:40 PM)',
      };
    }
    if (clock.minutes < 15 * 60 + 50) {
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
        statusLabel: 'CAS Finalized',
        statusReason: 'Closing Auction concluded (3:40 PM) · Post-Close session starts at 3:50 PM IST',
        nextTransitionText: `Post-Close opens at 03:50 PM IST (${formatCountdown(
          15 * 60 + 50 - clock.minutes
        )})`,
        activeHoliday: matchingHoliday,
        benchmarkSymbol: cfg.benchmarkSymbol,
        subSessionLabel: 'CAS Complete · Waiting for 3:50 PM Post-Close',
        allowedOrderTypes: [],
        settlementMethodLabel: 'Final Closing Auction Price Locked',
      };
    }
    // 3:50 PM - 4:00 PM Post-Close Session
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
      status: 'OPEN',
      statusLabel: 'Post-Close Session',
      statusReason:
        'Post-Close Session (3:50–4:00 PM IST): Cash trades execute strictly at Final Closing Price',
      nextTransitionText: `Closes at 04:00 PM IST (${formatCountdown(16 * 60 - clock.minutes)})`,
      activeHoliday: matchingHoliday,
      benchmarkSymbol: cfg.benchmarkSymbol,
      subSessionLabel: 'Post-Close 3:50–4:00 PM · Final Closing Price Only',
      allowedOrderTypes: ['LIMIT'],
      settlementMethodLabel: 'Final Closing Price Execution (3:50–4:00 PM)',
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
    ...(cfg.exchange === 'NFO'
      ? {
          settlementMethodLabel: 'Expiring F&O settles on 3:00–3:30 PM VWAP (SEBI Dec 7, 2026)',
          fnoCutoffLabel: 'Expiring Index 3:30 PM · Non-Expiring Index & Stock F&O 3:45 PM',
        }
      : cfg.exchange === 'NSE' || cfg.exchange === 'BSE'
      ? {
          settlementMethodLabel: '10-Min CAS (3:30–3:40 PM) · Post-Close (3:50–4:00 PM)',
        }
      : {}),
  };
}

export function isExchangeOpenWithHolidays(
  exchange: string,
  now: Date = new Date(),
  holidays: ExchangeHolidayEntry[] = BASE_EXCHANGE_HOLIDAYS
): boolean {
  return getExchangeSessionStatus(exchange, now, holidays).isOpen;
}

export type SebiCasFnoPhase =
  | 'PRE_MARKET'
  | 'REGULAR_CONTINUOUS'
  | 'VWAP_SETTLEMENT_WINDOW'
  | 'CAS_TRANSITION'
  | 'CAS_MARKET_LIMIT'
  | 'CAS_LIMIT_ONLY_RANDOM_CLOSE'
  | 'FNO_EXTENDED_WINDOW'
  | 'CAS_BUFFER'
  | 'POST_CLOSE_SESSION'
  | 'CLOSED';

export interface SebiCasFnoSessionState {
  effectiveFrom: '2026-12-07';
  isEffectiveByClock: boolean;
  istDate: string;
  istMinutes: number;
  istTimeLabel: string;
  phase: SebiCasFnoPhase;
  phaseLabel: string;
  orderEntryAllowed: boolean;
  allowedOrderTypes: Array<'MARKET' | 'LIMIT'>;
  settlementBasis: string;
  fnoCutoffSummary: string;
  detailMessage: string;
}

export function getCurrentIstClock(now: Date = new Date()): {
  istDate: string;
  istMinutes: number;
  istTimeLabel: string;
} {
  const parts = getZonedClockParts('Asia/Kolkata', now);
  return {
    istDate: parts.localDate,
    istMinutes: parts.minutes,
    istTimeLabel: `${parts.localTimeAMPM} IST`,
  };
}

export function getSebiCasAndFnoSessionState(params?: {
  now?: Date;
  overrideIstMinutes?: number | null;
  instrumentType?: 'CASH_EQUITY' | 'INDEX_DERIVATIVE' | 'STOCK_DERIVATIVE' | 'COMMODITY_CURRENCY';
  isExpiringToday?: boolean;
}): SebiCasFnoSessionState {
  const now = params?.now ?? new Date();
  const clock = getZonedClockParts('Asia/Kolkata', now);
  const istMinutes =
    typeof params?.overrideIstMinutes === 'number' && Number.isFinite(params.overrideIstMinutes)
      ? Math.max(0, Math.min(1439, Math.round(params.overrideIstMinutes)))
      : clock.minutes;
  const instrumentType = params?.instrumentType ?? 'CASH_EQUITY';
  const isExpiringToday = Boolean(params?.isExpiringToday);
  const isEffectiveByClock = clock.localDate >= '2026-12-07';
  const istTimeLabel =
    typeof params?.overrideIstMinutes === 'number'
      ? formatMinutesToAMPM(istMinutes, 'IST')
      : `${clock.localTimeAMPM} IST`;

  const fnoCutoffSummary =
    'Expiring Index Derivatives stop at 3:30 PM IST · Non-Expiring Index & Stock Derivatives (incl. expiry days) run until 3:45 PM IST';

  if (instrumentType === 'COMMODITY_CURRENCY') {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'REGULAR_CONTINUOUS',
      phaseLabel: 'MCX / CDS Regulated Session',
      orderEntryAllowed: true,
      allowedOrderTypes: ['MARKET', 'LIMIT'],
      settlementBasis: 'Exchange Commodity / Currency Settlement Schedule',
      fnoCutoffSummary: 'MCX 09:00 AM–11:30 PM IST · NSE-CDS 09:00 AM–05:00 PM IST',
      detailMessage: 'MCX & NSE-CDS follow their extended commodity/currency exchange trading windows.',
    };
  }

  // F&O Rules (Index & Stock Derivatives)
  if (instrumentType === 'INDEX_DERIVATIVE' || instrumentType === 'STOCK_DERIVATIVE') {
    const settlementBasis =
      '3:00 PM – 3:30 PM VWAP (Expiring Stock & Index Futures/Options — replaces closing auction price)';

    if (istMinutes < 9 * 60 + 15) {
      return {
        effectiveFrom: '2026-12-07',
        isEffectiveByClock,
        istDate: clock.localDate,
        istMinutes,
        istTimeLabel,
        phase: 'PRE_MARKET',
        phaseLabel: 'Pre-Market (F&O Opens 09:15 AM IST)',
        orderEntryAllowed: true,
        allowedOrderTypes: ['MARKET', 'LIMIT'],
        settlementBasis,
        fnoCutoffSummary,
        detailMessage: 'Pre-open queue; continuous F&O opens at 09:15 AM IST.',
      };
    }

    if (istMinutes < 15 * 60) {
      return {
        effectiveFrom: '2026-12-07',
        isEffectiveByClock,
        istDate: clock.localDate,
        istMinutes,
        istTimeLabel,
        phase: 'REGULAR_CONTINUOUS',
        phaseLabel: 'Regular F&O Trading (09:15 AM – 03:30 PM IST)',
        orderEntryAllowed: true,
        allowedOrderTypes: ['MARKET', 'LIMIT'],
        settlementBasis,
        fnoCutoffSummary,
        detailMessage:
          'All Index & Stock Futures/Options active. Expiry settlement VWAP window runs 3:00 PM – 3:30 PM IST.',
      };
    }

    if (istMinutes < 15 * 60 + 30) {
      return {
        effectiveFrom: '2026-12-07',
        isEffectiveByClock,
        istDate: clock.localDate,
        istMinutes,
        istTimeLabel,
        phase: 'VWAP_SETTLEMENT_WINDOW',
        phaseLabel: 'F&O Expiry VWAP Settlement Window (3:00 PM – 3:30 PM IST)',
        orderEntryAllowed: true,
        allowedOrderTypes: ['MARKET', 'LIMIT'],
        settlementBasis,
        fnoCutoffSummary,
        detailMessage: isExpiringToday
          ? 'Expiring contract is inside the 3:00–3:30 PM VWAP settlement averaging window. Expiring Index Derivatives stop at 3:30 PM.'
          : '3:00–3:30 PM VWAP window active for expiring contracts; this non-expiring/stock contract continues trading until 3:45 PM IST.',
      };
    }

    if (istMinutes < 15 * 60 + 45) {
      if (instrumentType === 'INDEX_DERIVATIVE' && isExpiringToday) {
        return {
          effectiveFrom: '2026-12-07',
          isEffectiveByClock,
          istDate: clock.localDate,
          istMinutes,
          istTimeLabel,
          phase: 'CLOSED',
          phaseLabel: 'Expiring Index F&O Cut-Off Reached (Stopped at 3:30 PM IST)',
          orderEntryAllowed: false,
          allowedOrderTypes: [],
          settlementBasis,
          fnoCutoffSummary,
          detailMessage:
            'SEBI Dec 7, 2026 Rule: Expiring index derivatives stop trading at 3:30 PM IST and settle on the 3:00–3:30 PM VWAP. Only non-expiring index F&O and stock F&O trade until 3:45 PM.',
        };
      }
      return {
        effectiveFrom: '2026-12-07',
        isEffectiveByClock,
        istDate: clock.localDate,
        istMinutes,
        istTimeLabel,
        phase: 'FNO_EXTENDED_WINDOW',
        phaseLabel: 'Extended F&O Session (3:30 PM – 3:45 PM IST)',
        orderEntryAllowed: true,
        allowedOrderTypes: ['MARKET', 'LIMIT'],
        settlementBasis,
        fnoCutoffSummary,
        detailMessage:
          instrumentType === 'STOCK_DERIVATIVE'
            ? 'Permitted until 3:45 PM IST (Stock Futures & Options remain open until 3:45 PM even on expiry days; expiring contracts settle at 3:00–3:30 PM VWAP).'
            : 'Permitted until 3:45 PM IST (Non-expiring Index Derivatives continue trading after 3:30 PM while expiring index contracts stopped at 3:30 PM).',
      };
    }

    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'CLOSED',
      phaseLabel: 'F&O Market Closed (After 3:45 PM IST)',
      orderEntryAllowed: false,
      allowedOrderTypes: [],
      settlementBasis,
      fnoCutoffSummary,
      detailMessage: 'All F&O trading closed at 3:45 PM IST (Expiring Index stopped at 3:30 PM).',
    };
  }

  // CASH_EQUITY Rules (Regular 9:15-3:30 + 10-Min CAS 3:30-3:40 + Post-Close 3:50-4:00)
  const cashSettlementBasis =
    '10-Min Closing Auction (3:30–3:40 PM IST) · Post-Close at Final Closing Price (3:50–4:00 PM IST)';

  if (istMinutes < 9 * 60 + 15) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'PRE_MARKET',
      phaseLabel: 'Pre-Market Session',
      orderEntryAllowed: true,
      allowedOrderTypes: ['MARKET', 'LIMIT'],
      settlementBasis: cashSettlementBasis,
      fnoCutoffSummary,
      detailMessage: 'Cash market opens at 09:15 AM IST.',
    };
  }

  if (istMinutes < 15 * 60 + 30) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'REGULAR_CONTINUOUS',
      phaseLabel: 'Regular Cash Session (09:15 AM – 03:30 PM IST)',
      orderEntryAllowed: true,
      allowedOrderTypes: ['MARKET', 'LIMIT'],
      settlementBasis: cashSettlementBasis,
      fnoCutoffSummary,
      detailMessage:
        istMinutes >= 15 * 60
          ? 'Regular cash trading runs until 3:30 PM (3:00–3:30 PM VWAP is concurrently recorded for F&O expiry settlement), followed by 10-Min CAS at 3:30 PM.'
          : 'Regular continuous cash-market trading active until 3:30 PM IST.',
    };
  }

  if (istMinutes < 15 * 60 + 31) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'CAS_TRANSITION',
      phaseLabel: '10-Min CAS Phase 1 · Reference Price & Transition (3:30 – 3:31 PM)',
      orderEntryAllowed: false,
      allowedOrderTypes: [],
      settlementBasis: cashSettlementBasis,
      fnoCutoffSummary,
      detailMessage:
        '3:30 PM – 3:31 PM IST: Exchange calculates reference price and transitions eligible F&O stock orders into the 10-minute Closing Auction Session. New order entry paused for 1 minute.',
    };
  }

  if (istMinutes < 15 * 60 + 36) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'CAS_MARKET_LIMIT',
      phaseLabel: '10-Min CAS Phase 2 · Market & Limit Orders Open (3:31 – 3:36 PM)',
      orderEntryAllowed: true,
      allowedOrderTypes: ['MARKET', 'LIMIT'],
      settlementBasis: cashSettlementBasis,
      fnoCutoffSummary,
      detailMessage:
        '3:31 PM – 3:36 PM IST: Both Market and Limit orders can be placed, modified, or cancelled in the 10-minute Closing Auction.',
    };
  }

  if (istMinutes < 15 * 60 + 40) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'CAS_LIMIT_ONLY_RANDOM_CLOSE',
      phaseLabel: '10-Min CAS Phase 3 · Limit Orders Only · Random Close 3:38–3:40 PM',
      orderEntryAllowed: true,
      allowedOrderTypes: ['LIMIT'],
      settlementBasis: cashSettlementBasis,
      fnoCutoffSummary,
      detailMessage:
        '3:36 PM onwards: Market orders are prohibited. Limit orders ONLY; order entry closes randomly between 3:38 PM and 3:40 PM IST.',
    };
  }

  if (istMinutes < 15 * 60 + 50) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'CAS_BUFFER',
      phaseLabel: 'CAS Concluded · Waiting for Post-Close (3:40 – 3:50 PM)',
      orderEntryAllowed: false,
      allowedOrderTypes: [],
      settlementBasis: cashSettlementBasis,
      fnoCutoffSummary,
      detailMessage:
        '10-Min Closing Auction ended (3:38–3:40 PM random close). Cash Post-Close Session opens at 3:50 PM IST.',
    };
  }

  if (istMinutes < 16 * 60) {
    return {
      effectiveFrom: '2026-12-07',
      isEffectiveByClock,
      istDate: clock.localDate,
      istMinutes,
      istTimeLabel,
      phase: 'POST_CLOSE_SESSION',
      phaseLabel: 'Cash Post-Close Session · Final Closing Price (3:50 – 4:00 PM)',
      orderEntryAllowed: true,
      allowedOrderTypes: ['LIMIT'],
      settlementBasis: 'Trades execute strictly at Final Closing Auction Price',
      fnoCutoffSummary,
      detailMessage:
        '3:50 PM – 4:00 PM IST: Cash-market post-close trades execute strictly at the final closing price (Limit / Fixed Close Price only).',
    };
  }

  return {
    effectiveFrom: '2026-12-07',
    isEffectiveByClock,
    istDate: clock.localDate,
    istMinutes,
    istTimeLabel,
    phase: 'CLOSED',
    phaseLabel: 'Cash Market Closed (After 4:00 PM IST)',
    orderEntryAllowed: false,
    allowedOrderTypes: [],
    settlementBasis: cashSettlementBasis,
    fnoCutoffSummary,
    detailMessage: 'Cash market & post-close session concluded at 4:00 PM IST.',
  };
}

