import { config, WEEKDAYS } from '@ts/traxx/config';

/*------------------------------------*\
  #DAY
  Days as ISO strings (YYYY-MM-DD) in local time. The day changes at 3 o'clock.
\*------------------------------------*/

const pad = (n: number): string => String(n).padStart(2, '0');

export function toIso(date: Date): string {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Noon, so adding days never trips over daylight saving */
export function fromIso(iso: string): Date {
    return new Date(`${iso}T12:00:00`);
}

/** Day a moment counts for */
export function dayOf(timestamp: number): string {
    return toIso(new Date(timestamp - config.dayStartsAt * 3_600_000));
}

export function today(): string {
    return dayOf(Date.now());
}

export function addDays(iso: string, days: number): string {
    const date = fromIso(iso);
    date.setDate(date.getDate() + days);
    return toIso(date);
}

/** Monday of the week the day is in */
export function weekStart(iso: string): string {
    const weekday = fromIso(iso).getDay();
    return addDays(iso, weekday === 0 ? -6 : 1 - weekday);
}

/** "Mo 21.12." */
export function dateLabel(iso: string): string {
    const [, month, day] = iso.split('-');
    return `${WEEKDAYS[fromIso(iso).getDay()]} ${day}.${month}.`;
}

/** "Heute", "Gestern" or the weekday */
export function dayName(iso: string): string {
    const now = today();
    if (iso === now) return 'Heute';
    if (iso === addDays(now, -1)) return 'Gestern';
    return fromIso(iso).toLocaleDateString('de-DE', { weekday: 'long' });
}

/** "14.–20.12." or "28.12.–03.01." */
export function weekLabel(monday: string): string {
    const sunday = addDays(monday, 6);
    const [, m1, d1] = monday.split('-');
    const [, m2, d2] = sunday.split('-');
    return m1 === m2 ? `${d1}.–${d2}.${m2}.` : `${d1}.${m1}.–${d2}.${m2}.`;
}

/** "14:20" */
export function timeLabel(timestamp: number): string {
    const date = new Date(timestamp);
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Moment for an entry added later: the given clock time on the given day.
 * Times before the day change belong to the night after, e.g. 01:30 on "Mo" is early Tuesday.
 */
export function momentOn(iso: string, time: string): number {
    const [hours, minutes] = time.split(':').map(Number);
    const date = fromIso(iso);
    date.setHours(hours || 0, minutes || 0, 0, 0);
    if ((hours || 0) < config.dayStartsAt) date.setDate(date.getDate() + 1);
    return date.getTime();
}
