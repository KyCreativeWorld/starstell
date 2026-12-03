/**
 * Fits an oversized demo upload into the demo's data budget: the most recent
 * dated data is kept, older data is left out, and large undated files are cut
 * to a sample.
 *
 * Dating works per file, without assuming any particular program made it:
 *   calendar (.ics)   each event's DTSTART (repeating events count as undated, since they still happen)
 *   CSV / JSON        one date field per file, chosen by name and by its values
 *                     (work dates first; created / submitted / end dates only if
 *                     there is nothing better; hire and birth dates never)
 *   text lines        the earliest date in the line
 *   file name         a date in the name dates every record without its own (Slack exports)
 * When none of that finds a date in a large CSV/JSON file, the AI can be asked
 * which field holds it (`askDateColumn`), from the header and a few rows.
 *
 * A file whose newest date is long before the rest of the upload (an employee
 * list with start dates, say) is treated as undated reference data.
 *
 * Budget: undated records (employee lists, notes, PDFs) get up to a quarter of
 * it, or more when the dated data needs less. Small undated files are kept
 * whole first; one that doesn't fit is cut to its first rows and reported as a
 * sample. Dated records fill the rest a whole day at a time, newest first.
 */
import { fileBlock, recordLine, type AuditRecord, type ReadFile, type ReadResult } from '../readAuditFiles';
import { estimateTokens } from '../pipeline/modelClient';
import { dateInFileName, dateOfValue, type DayOrder, earliestDateIn, inferOrder } from './dates';

/** An undated file cut down to its first records. */
export interface FileSample {
  path: string;
  kept: number;
  total: number;
}

export interface TrimSummary {
  /** First and last kept day of dated data, YYYY-MM-DD. */
  keptFrom: string;
  keptTo: string;
  /** Dated records kept and left out. */
  keptRecords: number;
  droppedRecords: number;
  /** The newest day left out, or null if no dated records were left out. */
  droppedThrough: string | null;
  /** True when even the newest day didn't fit, so only part of it was kept. */
  partialDay: boolean;
  /** Undated files cut to a sample. */
  samples: FileSample[];
  /** Files whose date field the AI picked out. */
  datedByAi: string[];
}

export type FitResult =
  | { ok: true; data: ReadResult; tokens: number; totalTokens: number; trim: TrimSummary | null }
  | { ok: false; totalTokens: number; reason: string };

/** The AI's answer about a file: which field holds each record's date, and whether numeric dates are day first. */
export interface DateColumnGuess {
  column: string | null;
  dayFirst: boolean | null;
}
export type AskDateColumn = (file: ReadFile, sample: string) => Promise<DateColumnGuess | null>;

/** Share of the budget undated records may always use. */
const UNDATED_SHARE = 0.25;
/** A file whose newest date is this many days older than the upload's newest is reference data. */
const REFERENCE_GAP_DAYS = 60;
/** Most files the AI is asked about per upload. */
const MAX_AI_QUESTIONS = 3;
/** Records looked at when judging a field. */
const SCAN_RECORDS = 60;

const DATE_WORD = /^(date|datetime|timestamp|ts|start|starts|started|begin|day|time|when|period|week|occurred|sent|activity)/;
const NEVER_WORD = /^(hire|hired|birth|birthday|dob|born|expir|terminat|anniversary)/;
const LATER_WORD = /^(creat|updat|modif|submit|logged|entered|approv|end|ended|stop|finish|due|export|sync|last|close|closed)/;

/** Field name as lowercase words: "eventStart_date" -> ["event", "start", "date"]; "start.dateTime" -> ["start", "date", "time"]. */
const fieldWords = (field: string) =>
  field
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

/** The fields a CSV/JSON file's records have. */
const fieldsOf = (file: ReadFile) =>
  file.columns ?? [...new Set(file.records.slice(0, SCAN_RECORDS).flatMap((r) => Object.keys(r.cells ?? {})))];

/** Picks the field that best gives each record's date, or null. */
function pickDateField(file: ReadFile): { field: string; order: DayOrder } | null {
  const sample = file.records.slice(0, SCAN_RECORDS);
  let best: { field: string; order: DayOrder; tier: number } | null = null;
  for (const field of fieldsOf(file)) {
    const words = fieldWords(field);
    if (words.some((w) => NEVER_WORD.test(w))) continue;
    const named = words.some((w) => DATE_WORD.test(w));
    const values = sample.map((r) => r.cells?.[field]?.trim() ?? '').filter(Boolean);
    if (values.length < Math.min(3, sample.length)) continue;
    const order = inferOrder(values);
    // Bare numbers count as Unix time only in a field named like a date.
    const parsed = values.filter((v) => (named || !/^\d+(\.\d+)?$/.test(v)) && dateOfValue(v, order) !== null).length;
    if (parsed / values.length < 0.8) continue;
    const later = words.some((w) => LATER_WORD.test(w));
    const tier = later ? 2 : named ? 0 : 1;
    if (!best || tier < best.tier) best = { field, order, tier };
  }
  return best;
}

/** Each record's date, for the records that have one. */
function dateRecords(file: ReadFile, forced?: { field: string; order: DayOrder }): Map<AuditRecord, string> {
  const dates = new Map<AuditRecord, string>();
  if (file.kind === 'ics') {
    for (const r of file.records) {
      if (/\bRRULE[:;]/.test(r.text)) continue;
      const start = r.text.match(/\bDTSTART[^:|]*:([^|\s]+)/);
      const d = start ? earliestDateIn(start[1]) : null;
      if (d) dates.set(r, d);
    }
  } else if (file.kind === 'csv' || file.kind === 'json') {
    const pick = forced ?? pickDateField(file);
    if (pick) {
      for (const r of file.records) {
        const v = r.cells?.[pick.field];
        const d = v ? dateOfValue(v, pick.order) : null;
        if (d) dates.set(r, d);
      }
    }
  } else if (file.kind === 'text') {
    const order = inferOrder(file.records.slice(0, SCAN_RECORDS).map((r) => r.text));
    for (const r of file.records) {
      const d = earliestDateIn(r.text, order);
      if (d) dates.set(r, d);
    }
  }
  const fromName = dateInFileName(file.path);
  if (fromName) for (const r of file.records) if (!dates.has(r)) dates.set(r, fromName);
  return dates;
}

const daysBetween = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
const blocksTokens = (files: ReadFile[]) => estimateTokens(files.map((f) => fileBlock(f, f.records)).join('\n\n').length);

/**
 * Keeps the upload as is when it fits `budget` tokens; otherwise keeps the most
 * recent dated data and a share of the undated data, as described above.
 */
export async function fitToBudget(
  data: ReadResult,
  budget: number,
  opts: { askDateColumn?: AskDateColumn; onProgress?: (message: string) => void } = {},
): Promise<FitResult> {
  const files = data.files.filter((f) => f.records.length);
  const totalTokens = blocksTokens(files);
  if (totalTokens <= budget) return { ok: true, data: { ...data, files }, tokens: totalTokens, totalTokens, trim: null };

  const budgetChars = Math.floor(budget * 3 * 0.98);
  const size = new Map<AuditRecord, number>();
  const fileSize = new Map<ReadFile, number>();
  for (const f of files) {
    let n = 0;
    for (const r of f.records) {
      const s = recordLine(f, r).length + 1;
      size.set(r, s);
      n += s;
    }
    fileSize.set(f, n);
  }
  const datesByFile = new Map(files.map((f) => [f, dateRecords(f)]));

  // Large CSV/JSON files with no date found: ask the AI which field holds it.
  const datedByAi: string[] = [];
  if (opts.askDateColumn) {
    const unknown = files
      .filter((f) => (f.kind === 'csv' || f.kind === 'json') && !datesByFile.get(f)!.size && fileSize.get(f)! > budgetChars * 0.1)
      .sort((a, b) => fileSize.get(b)! - fileSize.get(a)!)
      .slice(0, MAX_AI_QUESTIONS);
    for (const f of unknown) {
      opts.onProgress?.(`Asking the AI which field in ${f.path.split('/').pop()} holds the date…`);
      const guess = await opts.askDateColumn(f, fileBlock(f, f.records.slice(0, 8))).catch(() => null);
      const field = guess?.column && fieldsOf(f).includes(guess.column) ? guess.column : null;
      if (!field) continue;
      const order: DayOrder =
        guess!.dayFirst === true ? 'DMY' : guess!.dayFirst === false ? 'MDY' : inferOrder(f.records.map((r) => r.cells?.[field] ?? ''));
      const dates = dateRecords(f, { field, order });
      if (dates.size) {
        datesByFile.set(f, dates);
        datedByAi.push(f.path);
      }
    }
  }

  // Reference files (dates far older than the rest) count as undated.
  let newest = '';
  for (const dates of datesByFile.values()) for (const d of dates.values()) if (d > newest) newest = d;
  for (const [f, dates] of datesByFile) {
    let fileNewest = '';
    for (const d of dates.values()) if (d > fileNewest) fileNewest = d;
    if (fileNewest && daysBetween(fileNewest, newest) > REFERENCE_GAP_DAYS) datesByFile.set(f, new Map());
  }

  const dated = new Map<AuditRecord, string>();
  for (const dates of datesByFile.values()) for (const [r, d] of dates) dated.set(r, d);
  if (!dated.size) {
    return {
      ok: false,
      totalTokens,
      reason: "None of the records have dates the app or the AI could find, so there's no way to tell which part is the most recent.",
    };
  }

  // Fixed cost: each file's wrapper and header.
  let used = files.reduce((n, f) => n + fileBlock(f, []).length + 2, 0);
  let datedTotal = 0;
  for (const r of dated.keys()) datedTotal += size.get(r)!;

  // Undated records: small files whole first, then the first rows of what doesn't fit.
  const undatedCap = Math.max(budgetChars * UNDATED_SHARE, budgetChars - used - datedTotal);
  const keptUndated = new Set<AuditRecord>();
  const samples: FileSample[] = [];
  const undatedGroups = files
    .map((f) => {
      const records = f.records.filter((r) => !dated.has(r));
      return { f, records, chars: records.reduce((n, r) => n + size.get(r)!, 0) };
    })
    .filter((g) => g.records.length)
    .sort((a, b) => a.chars - b.chars);
  let undatedUsed = 0;
  for (const g of undatedGroups) {
    if (undatedUsed + g.chars <= undatedCap) {
      g.records.forEach((r) => keptUndated.add(r));
      undatedUsed += g.chars;
      continue;
    }
    let kept = 0;
    for (const r of g.records) {
      if (undatedUsed + size.get(r)! > undatedCap) break;
      keptUndated.add(r);
      undatedUsed += size.get(r)!;
      kept++;
    }
    samples.push({ path: g.f.path, kept, total: g.records.length });
  }
  used += undatedUsed;

  // Dated records: whole days, newest first.
  const byDay = new Map<string, number>();
  for (const [r, d] of dated) byDay.set(d, (byDay.get(d) ?? 0) + size.get(r)!);
  const days = [...byDay.keys()].sort().reverse();
  let cutoff: string | null = null;
  for (const d of days) {
    if (used + byDay.get(d)! > budgetChars) break;
    used += byDay.get(d)!;
    cutoff = d;
  }
  // Not even the newest day fits: keep as much of it as does.
  const partial = new Set<AuditRecord>();
  if (!cutoff) {
    for (const f of files) {
      for (const r of f.records) {
        if (dated.get(r) !== days[0] || used + size.get(r)! > budgetChars) continue;
        partial.add(r);
        used += size.get(r)!;
      }
    }
    if (!partial.size) {
      return { ok: false, totalTokens, reason: 'There is no room left for any dated records after the undated ones.' };
    }
  }

  let keptRecords = 0;
  let droppedRecords = 0;
  const trimmedFiles = files
    .map((f) => ({
      ...f,
      records: f.records.filter((r) => {
        const d = dated.get(r);
        if (!d) return keptUndated.has(r);
        const keep = cutoff ? d >= cutoff : partial.has(r);
        if (keep) keptRecords++;
        else droppedRecords++;
        return keep;
      }),
    }))
    .filter((f) => f.records.length);

  const keptFrom = cutoff ?? days[0];
  const olderDays = days.filter((d) => d < keptFrom);
  return {
    ok: true,
    data: { ...data, files: trimmedFiles },
    tokens: blocksTokens(trimmedFiles),
    totalTokens,
    trim: {
      keptFrom,
      keptTo: days[0],
      keptRecords,
      droppedRecords,
      droppedThrough: olderDays[0] ?? null,
      partialDay: !cutoff,
      samples,
      datedByAi,
    },
  };
}
