/**
 * Finds calendar dates in exported data without knowing which program made it.
 * Recognizes:
 *   2026-11-23, 2026/11/23, 2026-11-23T09:00:00Z   ISO and its variants
 *   20261123, 20261123T090000Z                     compact (iCalendar)
 *   11/23/2026, 23/11/2026, 23.11.2026             numeric, month or day first
 *   Nov 23, 2026 · 23 November 2026 · Mon, 23 Nov 2026 09:00:00 GMT
 *   1795435200, 1795435200.000200, 1795435200000   Unix time (seconds or ms), whole values only
 * Every date is returned as YYYY-MM-DD, and only years 2000–2099 count.
 */

/** For numeric dates like 03/04/2026: month first (US) or day first (most other places). */
export type DayOrder = 'MDY' | 'DMY';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';

const ISO_RE = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g;
const COMPACT_RE = /\b(20\d{2})(\d{2})(\d{2})(?=T\d|\b)/g;
const NUMERIC_RE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/g;
const DAY_MONTH_RE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${MONTH},?[\\s-]+(\\d{4})(?!\\d)`, 'gi');
const MONTH_DAY_RE = new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, 'gi');
const EPOCH_S_RE = /^\d{10}(\.\d+)?$/;
const EPOCH_MS_RE = /^\d{13}$/;

/** YYYY-MM-DD for a real calendar day in 2000–2099, else null. */
function toIso(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // e.g. 31 April
  return dt.toISOString().slice(0, 10);
}

/** Month or day first, judged from a column's values: any first number above 12 means day first. */
export function inferOrder(values: Iterable<string>): DayOrder {
  let dayFirst = 0;
  let monthFirst = 0;
  for (const v of values) {
    for (const m of v.matchAll(NUMERIC_RE)) {
      if (Number(m[1]) > 12) dayFirst++;
      else if (Number(m[2]) > 12) monthFirst++;
    }
  }
  return dayFirst > monthFirst ? 'DMY' : 'MDY';
}

/** Every date written in the text, in no particular order. */
export function datesIn(text: string, order: DayOrder = 'MDY'): string[] {
  const out: (string | null)[] = [];
  for (const m of text.matchAll(ISO_RE)) out.push(toIso(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(COMPACT_RE)) out.push(toIso(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(NUMERIC_RE)) {
    const [a, b] = [+m[1], +m[2]];
    // A number above 12 settles it; otherwise use the column's order.
    const dayFirst = a > 12 || (b <= 12 && order === 'DMY');
    out.push(dayFirst ? toIso(+m[3], b, a) : toIso(+m[3], a, b));
  }
  for (const m of text.matchAll(DAY_MONTH_RE)) out.push(toIso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]));
  for (const m of text.matchAll(MONTH_DAY_RE)) out.push(toIso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]));
  return out.filter((d): d is string => d !== null);
}

const earliest = (dates: string[]) => (dates.length ? dates.reduce((a, b) => (b < a ? b : a)) : null);

/** The earliest date in free text, or null. */
export function earliestDateIn(text: string, order: DayOrder = 'MDY'): string | null {
  return earliest(datesIn(text, order));
}

/** The date in one field's value (Unix time allowed, since the whole value is a number), or null. */
export function dateOfValue(value: string, order: DayOrder = 'MDY'): string | null {
  const v = value.trim();
  if (!v) return null;
  if (EPOCH_S_RE.test(v) || EPOCH_MS_RE.test(v)) {
    const ms = EPOCH_MS_RE.test(v) ? Number(v) : Number(v) * 1000;
    const d = new Date(ms);
    return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return earliestDateIn(v, order);
}

/** A date in the file's own name (e.g. a Slack export's general/2026-11-23.json), or null. */
export function dateInFileName(path: string): string | null {
  const name = path.split('/').pop() ?? path;
  return earliestDateIn(name.replace(/\.[^.]+$/, ''));
}
