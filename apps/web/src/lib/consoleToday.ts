/**
 * "Today" on the console's calendar (2 Dec review): the selected scope's market zone (IST for India,
 * Boise for Idaho), else UTC as consoleTime says; never the operator's browser.
 */
import { readSelectedScope } from './adminScope';
import { timeZoneFor } from './consoleTime';

export function consoleZone(): string {
  return timeZoneFor(readSelectedScope()) ?? 'UTC';
}

/** YYYY-MM-DD for `now` in the console's zone. */
export function consoleToday(now: Date = new Date(), zone: string = consoleZone()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
