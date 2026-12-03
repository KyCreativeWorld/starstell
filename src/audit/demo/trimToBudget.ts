/**
 * Fits an oversized demo upload into the demo's data budget by keeping the most
 * recent data and leaving out the oldest.
 *
 * Each record gets a work date where one can be found reliably:
 *   calendar events   their DTSTART (repeating events stay, since they still happen)
 *   CSV / JSON rows   the earliest date in a column named like a date or start
 *                     (not hire, birth, created, submitted… dates)
 *   text lines        the earliest date in the line
 * Records with no date (employee lists, PDFs, notes) are always kept: they hold
 * the team labels and job titles the demo needs. Dated records are kept a whole
 * day at a time, newest first, until the next day would go over the budget.
 */
import { fileBlock, recordLine, type AuditRecord, type ReadFile, type ReadResult } from '../readAuditFiles';
import { estimateTokens } from '../pipeline/modelClient';

export interface TrimSummary {
  /** First and last kept day, YYYY-MM-DD. */
  keptFrom: string;
  keptTo: string;
  keptRecords: number;
  droppedRecords: number;
  /** Day before keptFrom's data starts, i.e. everything up to this day was left out. */
  droppedThrough: string;
}

export type FitResult =
  | { ok: true; data: ReadResult; tokens: number; totalTokens: number; trim: TrimSummary | null }
  | { ok: false; totalTokens: number; reason: string };

const DATE_RE = /\b(20\d{2})-(\d{2})-(\d{2})|\b(20\d{2})(\d{2})(\d{2})(?:T|\b)|\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g;
const DATE_WORD = /^(date|datetime|timestamp|start|started|begin|day|time|when|period|week)/;
const NOT_WORK_WORD = /^(hire|hired|birth|dob|creat|updat|modif|submit|logged|entered|approv|end|ended|stop|finish|due|expir)/;

/** Column name as lowercase words: "eventStart_date" -> ["event", "start", "date"]. */
const columnWords = (col: string) =>
  (col.split('.').pop() ?? col)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

/** The earliest valid date in the text, as YYYY-MM-DD, or null. */
function earliestDate(text: string): string | null {
  let best: string | null = null;
  for (const m of text.matchAll(DATE_RE)) {
    const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : m[4] ? [m[4], m[5], m[6]] : [m[9], m[7], m[8]];
    const month = Number(mo);
    const day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!best || iso < best) best = iso;
  }
  return best;
}

/** The record's work date, or null when it has none we can trust. */
export function recordDate(file: ReadFile, r: AuditRecord): string | null {
  if (file.kind === 'ics') {
    if (/\bRRULE[:;]/.test(r.text)) return null;
    const start = r.text.match(/\bDTSTART[^:|]*:([^|\s]+)/);
    return start ? earliestDate(start[1]) : null;
  }
  if (file.kind === 'csv' || file.kind === 'json') {
    if (!r.cells) return null;
    let best: string | null = null;
    for (const [col, value] of Object.entries(r.cells)) {
      const words = columnWords(col);
      if (!value || !words.some((w) => DATE_WORD.test(w)) || words.some((w) => NOT_WORK_WORD.test(w))) continue;
      const d = earliestDate(value);
      if (d && (!best || d < best)) best = d;
    }
    return best;
  }
  if (file.kind === 'text') return earliestDate(r.text);
  return null;
}

const dayBefore = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

const blocksTokens = (files: ReadFile[]) =>
  estimateTokens(files.map((f) => fileBlock(f, f.records)).join('\n\n').length);

/** Keeps the upload as is when it fits; otherwise keeps the most recent data that fits in `budget` tokens. */
export function fitToBudget(data: ReadResult, budget: number): FitResult {
  const files = data.files.filter((f) => f.records.length);
  const totalTokens = blocksTokens(files);
  if (totalTokens <= budget) return { ok: true, data: { ...data, files }, tokens: totalTokens, totalTokens, trim: null };

  const budgetChars = budget * 3;
  // Fixed cost: every file's wrapper and header, plus every undated record.
  let used = files.reduce((n, f) => n + fileBlock(f, []).length + 2, 0);
  const byDay = new Map<string, number>();
  const dates = new Map<AuditRecord, string>();
  for (const f of files) {
    for (const r of f.records) {
      const size = recordLine(f, r).length + 1;
      const d = recordDate(f, r);
      if (d) {
        dates.set(r, d);
        byDay.set(d, (byDay.get(d) ?? 0) + size);
      } else used += size;
    }
  }
  if (!dates.size || used >= budgetChars) {
    return {
      ok: false,
      totalTokens,
      reason: dates.size
        ? 'The records without dates (such as employee lists, PDFs and notes) are already over the limit on their own.'
        : "None of the records have dates, so there's no way to tell which part is the most recent.",
    };
  }

  const days = [...byDay.keys()].sort().reverse();
  let cutoff: string | null = null;
  for (const d of days) {
    if (used + byDay.get(d)! > budgetChars) break;
    used += byDay.get(d)!;
    cutoff = d;
  }
  if (!cutoff) {
    return { ok: false, totalTokens, reason: `Even the most recent single day (${days[0]}) is over the limit on its own.` };
  }

  let kept = 0;
  let dropped = 0;
  const trimmedFiles = files
    .map((f) => ({
      ...f,
      records: f.records.filter((r) => {
        const d = dates.get(r);
        const keep = !d || d >= cutoff!;
        if (d) {
          if (keep) kept++;
          else dropped++;
        }
        return keep;
      }),
    }))
    .filter((f) => f.records.length);

  return {
    ok: true,
    data: { ...data, files: trimmedFiles },
    tokens: blocksTokens(trimmedFiles),
    totalTokens,
    trim: { keptFrom: cutoff, keptTo: days[0], keptRecords: kept, droppedRecords: dropped, droppedThrough: dayBefore(cutoff) },
  };
}
