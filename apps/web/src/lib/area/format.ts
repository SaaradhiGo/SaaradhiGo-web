import { oneLine } from '@/lib/money';
/**
 * Money and dates on the signed-in screens (owner, 2026-11-08).
 *
 * Money: the trip's own currency, in the reader's locale, through
 * Intl.NumberFormat, always with the currency's own decimals ("₹0.00",
 * "₹631.55"; owner, 8 Nov).
 *
 * Dates: always in the trip's market time zone, in the MARKET's style (dateLocale: the USA month-first,
 * A list row has two lines: "Today" / "Yesterday" over the full date and time
 * ("Sun, 8 Nov · 9:12 am"), or the date over the time; anything older than
 * seven days carries the year when it is not this year. A trip without a
 * time zone uses the market's (marketZone), and a date that cannot be read
 * shows nothing rather than breaking the page.
 */
export type When = { first: string; second: string };

const DAY = 86_400_000;

export function money(amount: string | number | null | undefined, currency: string | null | undefined, locale: string): string | null {
  if (amount === null || amount === undefined || amount === '' || !currency) return null;
  const raw = Number(amount);
  if (!Number.isFinite(raw)) return null;
  // 23 Nov (owner): India money reads in whole rupees everywhere, averages included ("₹176", not
  // "₹176.35"); other currencies keep their cents. `|| 0` turns -0 into 0 ("-₹0").
  const inr = currency.toUpperCase() === 'INR';
  const n = (inr ? Math.round(raw) : raw) || 0;
  const digits = inr ? 0 : 2;
  try {
    return oneLine(new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n));
  } catch {
    return null;
  }
}

/**
 * A fare (17 Nov standard): India's fares are whole rupees (the server rounds them, base/money.round_fare),
 * so they read "₹393"; other currencies keep their cents ("$18.40"). Anything not whole keeps its decimals.
 */
export function fare(amount: string | number | null | undefined, currency: string | null | undefined, locale: string): string | null {
  if (amount === null || amount === undefined || amount === '' || !currency) return null;
  const raw = Number(amount);
  if (!Number.isFinite(raw)) return null;
  const n = raw || 0;
  const whole = currency.toUpperCase() === 'INR' && Number.isInteger(n);
  if (!whole) return money(amount, currency, locale);
  try {
    return oneLine(new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n));
  } catch {
    return null;
  }
}

/**
 * A fee, commission or other amount taken off (11 Nov): "− ₹45.00" in red only when it is above
 * zero; nothing taken is a plain "₹0.00" in the normal colour, never "− ₹0.00".
 */
export function deduction(amount: string | number | null | undefined, currency: string | null | undefined, locale: string): { text: string; red: boolean } {
  // 19 Nov (owner): India's fees read in whole rupees ("− ₹10"); anything with paise keeps them.
  const text = fare(Math.abs(Number(amount ?? 0)) || 0, currency, locale) ?? '';
  // 2 Dec review: a fee that rounds to nothing (₹0.40 in whole rupees) is "₹0", never "− ₹0".
  const red = Number(amount ?? 0) > 0 && text !== (fare(0, currency, locale) ?? '');
  return { text: red ? oneLine(`− ${text}`) : text, red };
}

/** An amount added (tips): "+ ₹20.00" only when above zero, else a plain "₹0.00". */
export function addition(amount: string | number | null | undefined, currency: string | null | undefined, locale: string): string {
  const text = fare(amount ?? 0, currency, locale) ?? '';
  return Number(amount ?? 0) > 0 && text !== (fare(0, currency, locale) ?? '') ? oneLine(`+ ${text}`) : text;
}

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. */
function ymd(at: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}

/**
 * The market's time zone, for a trip or row that carries none. Every live
 * market is in India today, so it starts as India's; the driver pages set it
 * from the earnings API's `timezone` once that answers.
 */
let market = 'Asia/Kolkata';
export function setMarketZone(zone: string | null | undefined) {
  if (zone && valid(zone)) market = zone;
}
export const marketZone = () => market;

function valid(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

function tz(timeZone?: string | null): string {
  return timeZone && valid(timeZone) ? timeZone : market;
}

const readable = (iso: string | null | undefined): iso is string => !!iso && !Number.isNaN(Date.parse(iso));

/** A US time zone: the Americas (every US market) and Hawaii. */
export const isUsZone = (zone: string | null | undefined): boolean => /^(America\/|US\/|Pacific\/Honolulu$)/.test(zone ?? '');

/**
 * THE locale every date on these screens is written in (15 Nov, round 3): the MARKET's, read from
 * the trip's time zone (or the market zone the driver pages set), never from the site market the
 * visitor picked. In English a US date is month-first with a 12-hour clock ("Sat, Nov 14",
 * "Nov 9 – 15", "Nov 14, 2026", "7:30 PM"); an Indian one day-first ("Sat, 14 Nov", "14 Nov 2026",
 * "9:12 am"). Hindi, Telugu and Spanish keep their own order. `UTC` (a calendar day formatted at
 * noon) says nothing about the market, so the market zone decides.
 */
export function dateLocale(locale: string, timeZone?: string | null): string {
  if (!/^en(-|$)/i.test(locale)) return locale;
  const zone = timeZone && timeZone !== 'UTC' && valid(timeZone) ? timeZone : market;
  return isUsZone(zone) ? 'en-US' : 'en-IN';
}

/** "9:12 am" in the reader's locale. */
export function clock(iso: string, locale: string, timeZone?: string | null): string {
  if (!readable(iso)) return '';
  return new Intl.DateTimeFormat(dateLocale(locale, timeZone), { timeZone: tz(timeZone), hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

/** "7:30 PM" in the reader's OWN zone (a live trip's arrival), in the market's style. */
export function localClock(iso: string | null | undefined, locale: string): string | null {
  if (!readable(iso)) return null;
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return new Intl.DateTimeFormat(dateLocale(locale, here), { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

/** "Nov 14, 2026" / "14 Nov 2026", in the market's style. */
export function fullDate(iso: string | null | undefined, locale: string, timeZone?: string | null): string {
  if (!readable(iso)) return '';
  return month3(new Intl.DateTimeFormat(dateLocale(locale, timeZone), {
    timeZone: tz(timeZone), day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(iso)));
}

/** "Nov 14, 2026, 7:30 PM" / "14 Nov 2026, 19:30" — a moment shown in full (payouts paused until …). */
export function dateTime(iso: string | null | undefined, locale: string, timeZone?: string | null): string {
  if (!readable(iso)) return '';
  return `${fullDate(iso, locale, timeZone)}, ${clock(iso, locale, timeZone)}`;
}

/** Every short month in three letters (11 Nov): "Sep", never the British "Sept". */
export const month3 = (s: string) => s.replace(/\bSept\b/g, 'Sep');

/** "Sun, 8 Nov", with the year when it is not the current one. */
export function dateLabel(iso: string, locale: string, timeZone?: string | null, now = new Date(), withYear = false): string {
  if (!readable(iso)) return '';
  const zone = tz(timeZone);
  const at = new Date(iso);
  const otherYear = ymd(at, zone).slice(0, 4) !== ymd(now, zone).slice(0, 4);
  return month3(new Intl.DateTimeFormat(dateLocale(locale, timeZone), {
    timeZone: zone, weekday: 'short', day: 'numeric', month: 'short',
    ...(otherYear || withYear ? { year: 'numeric' } : {}),
  }).format(at));
}

/** The two lines of a trip, payout or receipt row. */
export function listWhen(
  iso: string | null | undefined,
  locale: string,
  timeZone: string | null | undefined,
  words: { today: string; yesterday: string },
  now = new Date(),
): When | null {
  if (!readable(iso)) return null;
  const zone = tz(timeZone);
  const ago = daysBetween(ymd(new Date(iso), zone), ymd(now, zone));
  const date = dateLabel(iso, locale, zone, now);
  const time = clock(iso, locale, zone);
  if (ago === 0) return { first: words.today, second: `${date} · ${time}` };
  if (ago === 1) return { first: words.yesterday, second: `${date} · ${time}` };
  // Older than seven days: the year too, when it is not this year (dateLabel).
  return { first: date, second: time };
}

/** "Mon 2", for the 7-day chart; `date` is a local YYYY-MM-DD. */
export function chartDay(date: string, locale: string): string {
  const at = new Date(`${date}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat(dateLocale(locale), { timeZone: 'UTC', weekday: 'short', day: 'numeric' }).formatToParts(at);
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const d = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${wd} ${d}`.trim();
}

/** "Mon 2 – Sun 8 Nov" for a period; `start`/`end` are local YYYY-MM-DD. */
export function rangeLabel(start: string, end: string, reader: string): string {
  const locale = dateLocale(reader);
  const fmt = (d: string, month: boolean) => {
    const at = new Date(`${d}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC', weekday: 'short', day: 'numeric', ...(month ? { month: 'short' } : {}),
    }).formatToParts(at);
    const pick = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return [pick('weekday'), pick('day'), month ? month3(pick('month')) : ''].filter(Boolean).join(' ');
  };
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  // 15 Nov (owner): the USA writes the month first, "Nov 9 – 15" (or "Oct 26 – Nov 1").
  if (locale === 'en-US') {
    const md = (d: string) => month3(new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
      .format(new Date(`${d}T12:00:00Z`)));
    if (start === end) return md(start);
    return sameMonth ? `${md(start)} – ${Number(end.slice(8, 10))}` : `${md(start)} – ${md(end)}`;
  }
  return `${fmt(start, !sameMonth)} – ${fmt(end, true)}`;
}

/** "November 2026", for "Rider since …". */
export function monthYear(iso: string | null | undefined, locale: string): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  return new Intl.DateTimeFormat(dateLocale(locale), { month: 'long', year: 'numeric' }).format(new Date(iso));
}

/**
 * Numeric dates by market (10 Nov v2): India dd/mm/yyyy, USA mm/dd/yyyy, whatever the browser's
 * own locale. Stored and sent as ISO (YYYY-MM-DD).
 */
export type DateOrder = 'dmy' | 'mdy';
export const dateOrder = (country: string | null | undefined): DateOrder => (country === 'US' ? 'mdy' : 'dmy');
export const datePlaceholder = (order: DateOrder) => (order === 'mdy' ? 'mm/dd/yyyy' : 'dd/mm/yyyy');

export function numericDate(iso: string | null | undefined, order: DateOrder): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m) return '';
  return order === 'mdy' ? `${m[2]}/${m[3]}/${m[1]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

/**
 * A calendar date to READ (not to type): the USA writes "Apr 12, 2029" (15 Nov, owner); India keeps
 * dd/mm/yyyy. Inputs keep `numericDate`.
 */
export function shownDate(iso: string | null | undefined, order: DateOrder): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m || order !== 'mdy') return numericDate(iso, order);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

/** What the driver typed, as ISO; null when it is not a real date. */
export function parseNumericDate(text: string, order: DateOrder): string | null {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(text);
  if (!m) return null;
  const [a, b, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [d, mo] = order === 'mdy' ? [b, a] : [a, b];
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "10 Nov" ("Nov 10" in the US) from an ISO instant, for "Uploaded 10 Nov". */
export function dayMonth(iso: string | null | undefined, locale: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '';
  return month3(new Intl.DateTimeFormat(dateLocale(locale), { timeZone: marketZone(), day: 'numeric', month: 'short' }).format(new Date(iso)));
}

const DOC_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A document date as "30 Nov 2027", in every market (owner, 2026-12-12). The YYYY-MM-DD is a
 * calendar date read as text, never through Date, so no time zone can move it a day.
 */
export function docDate(value: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  const month = m ? DOC_MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month || Number(m[3]) < 1 || Number(m[3]) > 31) return '—';
  return `${Number(m[3])} ${month} ${m[1]}`;
}
