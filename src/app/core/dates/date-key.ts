/**
 * The local calendar day of a moment as `YYYY-MM-DD`: the key every dated row is stored and
 * compared under. Built from the date's own parts so it never depends on locale data.
 */
export function toDateKey(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** The start of a `YYYY-MM-DD` day in local time; an invalid `Date` when the text is not such a day. */
export function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * The day `days` calendar days after a `YYYY-MM-DD` day, or before it when negative. Counted on the
 * calendar rather than in 24-hour steps, so a day that is 23 or 25 hours long is still one day.
 */
export function addDays(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  return toDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}
