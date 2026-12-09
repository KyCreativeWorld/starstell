/**
 * Step 1's timelines, built in code from every record (Section 4.3 of the
 * Phase 1 brief), and the per-person totals later steps read instead of the raw
 * records.
 *
 * The AI's part of Step 1 is the field map (which column holds what) and
 * identity resolution. Everything after that is sorting and arithmetic, which
 * code does exactly and in seconds; having the model rewrite every record as a
 * timeline entry took most of an audit's time and got sums wrong.
 *
 * Times are read as written (wall-clock), with no time-zone shift. Working days
 * are Monday to Friday; holidays aren't known, and the summary says so.
 */
import type { AuditRecord, ReadFile } from '../readAuditFiles';

type Json = Record<string, unknown>;

/** Which of the brief's ledgers a file is. */
export type Ledger = 'scheduled' | 'reported' | 'planned' | 'events' | 'other';

export const LEDGERS: Ledger[] = ['scheduled', 'reported', 'planned', 'events', 'other'];

/** The columns (or dotted JSON paths) holding each time concept in one file. */
export interface TimeFields {
  start?: string;
  end?: string;
  date?: string;
  hours?: string;
  status?: string;
  submitted?: string;
  approved?: string;
  created?: string;
  modified?: string;
  period_end?: string;
  billable?: string;
  title?: string;
}

export const TIME_FIELD_NAMES: (keyof TimeFields)[] = [
  'start',
  'end',
  'date',
  'hours',
  'status',
  'submitted',
  'approved',
  'created',
  'modified',
  'period_end',
  'billable',
  'title',
];

export interface FileRoles {
  ledger: Ledger;
  time: TimeFields;
  workItem: string[];
}

export interface TimelineInput {
  files: ReadFile[];
  people: { person_id: string; team_id: string | null }[];
  /** Record handle → the people it belongs to. */
  recordPeople: Map<string, string[]>;
  roles: Map<string, FileRoles>;
  /** The person an identifier value (an email, a name) belongs to, if any. */
  personOf: (value: string) => string | undefined;
  /** Replaces real names and emails in text that is kept (titles, work items). */
  scrub: (text: string) => string;
  /** YYYY-MM-DD: records dated after it are excluded as future-dated. */
  today: string;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** A time as written: the date, and seconds after midnight when a clock time is given. */
interface Stamp {
  date: string;
  secs: number | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Reads 2026-09-02, 2026-09-02T09:30[:00][Z|±hh:mm], 20260902T093000Z, 2026-09-02 09:30 and 9/2/2026 [9:30 am]. */
export function parseStamp(value: string | undefined | null): Stamp | null {
  const s = value?.trim();
  if (!s) return null;
  let m = /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ](\d{1,2}):?(\d{2})(?::?(\d{2}))?)?/.exec(s);
  if (m) {
    const date = validDate(+m[1], +m[2], +m[3]);
    if (!date) return null;
    return { date, secs: m[4] != null ? +m[4] * 3600 + +m[5] * 60 + (m[6] ? +m[6] : 0) : null };
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i.exec(s);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const date = validDate(year, +m[1], +m[2]);
    if (!date) return null;
    if (m[4] == null) return { date, secs: null };
    let h = +m[4];
    if (m[7]) h = (h % 12) + (m[7].toLowerCase() === 'pm' ? 12 : 0);
    return { date, secs: h * 3600 + +m[5] * 60 + (m[6] ? +m[6] : 0) };
  }
  return null;
}

const DAY_MS = 86_400_000;
const dayNum = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
const dateOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const isWorkday = (n: number) => {
  const d = new Date(n * DAY_MS).getUTCDay();
  return d !== 0 && d !== 6;
};
/** Seconds since the epoch, as written (no time zone). */
const absSecs = (s: Stamp) => dayNum(s.date) * 86_400 + (s.secs ?? 0);
const fmtStamp = (s: Stamp) =>
  s.secs == null ? s.date : `${s.date}T${pad(Math.floor(s.secs / 3600))}:${pad(Math.floor((s.secs % 3600) / 60))}`;

/** Working days from a to b: weekdays after a up to and including b (negative if b is before a). */
function workdaysBetween(a: string, b: string): number {
  const x = dayNum(a);
  const y = dayNum(b);
  if (y === x) return 0;
  const [lo, hi, sign] = y > x ? [x, y, 1] : [y, x, -1];
  let n = 0;
  for (let d = lo + 1; d <= hi; d++) if (isWorkday(d)) n++;
  return n * sign;
}

/** ISO week, e.g. "2026-W36". */
function isoWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return `${year}-W${pad(week)}`;
}

// ---------------------------------------------------------------------------
// Reading fields
// ---------------------------------------------------------------------------

/** An iCalendar event's properties: name → value (first one), plus every ATTENDEE line. */
function icsProps(r: AuditRecord): { props: Map<string, { params: string; value: string }>; attendees: { params: string; value: string }[] } {
  const props = new Map<string, { params: string; value: string }>();
  const attendees: { params: string; value: string }[] = [];
  for (const line of r.text.split(' | ')) {
    const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/.exec(line);
    if (!m) continue;
    const entry = { params: m[2], value: m[3] };
    if (m[1] === 'ATTENDEE') attendees.push(entry);
    if (!props.has(m[1])) props.set(m[1], entry);
  }
  return { props, attendees };
}

/** Reads hours from 7.5, "7,5", "1:30" or a minutes/seconds column. */
function parseHours(raw: string | undefined, field: string | undefined): number | null {
  const s = raw?.trim();
  if (!s) return null;
  const hm = /^(-?\d+):(\d{2})$/.exec(s);
  if (hm) return +hm[1] + (Math.sign(+hm[1] || 1) * +hm[2]) / 60;
  const n = Number(s.replace(',', '.').replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(n)) return null;
  if (field && /sec/i.test(field)) return n / 3600;
  if (field && /min/i.test(field)) return n / 60;
  return n;
}

const TRUE_WORDS = /^(true|yes|y|1|billable)$/i;

const NAME_GUESS: Record<keyof TimeFields, RegExp> = {
  start: /^(start|starts?_?at|start_?(date|time|datetime)|begin|from|dtstart)$/i,
  end: /^(end|ends?_?at|end_?(date|time|datetime)|finish|to_date|until|dtend)$/i,
  date: /^(date|day|work_?date|entry_?date|spent_?on|timestamp|ts|time|sent_?at|occurred_?at)$/i,
  hours: /^(hours|hrs|duration|duration_?(hours|hrs|minutes|mins|seconds|secs)|minutes|time_?spent|logged_?hours|booked_?hours|quantity)$/i,
  status: /^(status|state|response|response_?status|approval_?status)$/i,
  submitted: /^(submitted|submitted_?(at|on|date))$/i,
  approved: /^(approved|approved_?(at|on|date))$/i,
  created: /^(created|created_?(at|on|date)|createddate|creation_?date)$/i,
  modified: /^(modified|updated|modified_?(at|on|date)|updated_?(at|on)|lastmodifieddate)$/i,
  period_end: /^(period_?end|week_?ending|week_?end|period_?end_?date)$/i,
  billable: /^(billable|is_?billable)$/i,
  title: /^(title|subject|summary|name|description|task)$/i,
};

/** Fills in time fields the field map left out, by column name. */
export function guessTimeFields(f: ReadFile, given: TimeFields): TimeFields {
  const out: TimeFields = { ...given };
  for (const key of TIME_FIELD_NAMES) {
    if (out[key]) continue;
    const hit = (f.columns ?? []).find((c) => NAME_GUESS[key].test(c.split('.').pop() ?? c));
    if (hit) out[key] = hit;
  }
  return out;
}

/** A ledger for a file the field map didn't classify, from what its columns hold. */
export function guessLedger(f: ReadFile, t: TimeFields): Ledger {
  if (f.kind === 'ics') return 'scheduled';
  if (f.kind !== 'csv' && f.kind !== 'json') return 'other';
  const name = f.path.toLowerCase();
  if (/calendar|meeting|event/.test(name) && t.start) return 'scheduled';
  if (/booking|assignment|resourc|schedule|allocation/.test(name) && (t.start || t.date)) return 'planned';
  if (t.hours && (t.date || t.start)) return 'reported';
  if (t.start && t.end) return 'scheduled';
  if (t.date || t.start || t.created || t.modified) return 'events';
  return 'other';
}

// ---------------------------------------------------------------------------
// Timelines
// ---------------------------------------------------------------------------

interface Scheduled {
  handle: string;
  start: string;
  end: string | null;
  minutes: number | null;
  all_day?: true;
  title?: string;
  /** Internal: for overlap, load and fragmentation. */
  _day?: number;
  _from?: number;
  _to?: number;
}

interface Reported {
  handle: string;
  date: string;
  hours: number;
  work_item?: string;
  status?: string;
  billable?: boolean;
  submitted?: string;
  approved?: string;
  _period_end?: string;
}

interface Planned {
  handle: string;
  from: string;
  to: string;
  hours: number | null;
  work_item?: string;
  status?: string;
  created?: string;
  modified?: string;
}

interface Frame {
  tool: string;
  start: string;
  end: string;
  active_seconds: number;
  events: number;
  interruptions?: { tool: string; seconds: number }[];
  _from: number;
  _to: number;
  _session: boolean;
}

interface PersonData {
  scheduled: Scheduled[];
  reported: Reported[];
  planned: Planned[];
  events: { handle: string; tool: string; t: number; stamp: Stamp }[];
  declined: number;
  cancelled: number;
  excluded: { handle: string; reason: string }[];
  /** Workdays (day numbers) with any record. */
  days: Set<number>;
}

/** Interval union length, in minutes, of [from, to) pairs. */
function unionMinutes(spans: [number, number][]): number {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curFrom = -1;
  let curTo = -1;
  for (const [a, b] of sorted) {
    if (a >= curTo) {
      total += curTo - curFrom;
      curFrom = a;
      curTo = b;
    } else if (b > curTo) curTo = b;
  }
  return total + (curTo - curFrom);
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return round(s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo));
}

const dist = (values: number[]) =>
  values.length ? { median: quantile(values, 0.5), p90: quantile(values, 0.9), n: values.length } : undefined;

/** Drops undefined, null, empty arrays and empty objects, so summaries stay small. */
function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as T;
  if (!value || typeof value !== 'object') return value;
  const out: Json = {};
  for (const [k, v] of Object.entries(value as Json)) {
    if (k.startsWith('_') || v === undefined || v === null) continue;
    const c = compact(v);
    if (Array.isArray(c) && !c.length) continue;
    if (c && typeof c === 'object' && !Array.isArray(c) && !Object.keys(c).length) continue;
    out[k] = c;
  }
  return out as T;
}

export interface TimelineResult {
  /** Saved as Step 1's timelines: one entry per person, by layer. */
  timelines: Json[];
  /** Per-person totals for later steps (person-level working material). */
  summaries: Json[];
  /** What was used and why, for the step's run_metadata. */
  parameters: Json;
  /** Each reported (time-entry) row after cleaning, for hours by task type in Step 4. */
  reported: Map<string, { handle: string; hours: number; work_item?: string }[]>;
}

const MAX_FRAMES_KEPT = 1500;
const MAX_OVERLAPS_KEPT = 200;
const WORKDAY_FROM = 9 * 60;
const WORKDAY_TO = 17 * 60;

export function buildTimelines(input: TimelineInput): TimelineResult {
  const { files, people, recordPeople, roles, personOf, scrub, today } = input;
  const data = new Map<string, PersonData>();
  const of = (pid: string) => {
    let d = data.get(pid);
    if (!d) {
      d = { scheduled: [], reported: [], planned: [], events: [], declined: 0, cancelled: 0, excluded: [], days: new Set() };
      data.set(pid, d);
    }
    return d;
  };
  let unparsed = 0;
  const todayNum = dayNum(today);
  const allDays: number[] = [];
  const short = (s: string | undefined, n = 80) => (s ? scrub(s.trim()).slice(0, n) : undefined);

  for (const f of files) {
    const role = roles.get(f.id);
    if (!role || role.ledger === 'other') continue;
    const t = role.time;
    for (const r of f.records) {
      const pids = recordPeople.get(r.handle);
      if (!pids?.length) continue;
      const ics = f.kind === 'ics' ? icsProps(r) : null;
      const get = (field: string | undefined): string | undefined => {
        if (!field) return undefined;
        if (ics) return ics.props.get(field.toUpperCase())?.value;
        return r.cells?.[field];
      };
      const workItem = role.workItem.map((c) => get(c)).filter(Boolean).join(' / ') || undefined;
      const status = get(t.status ?? (ics ? 'STATUS' : undefined));

      if (role.ledger === 'scheduled') {
        const start = parseStamp(get(t.start ?? (ics ? 'DTSTART' : undefined)));
        const end = parseStamp(get(t.end ?? (ics ? 'DTEND' : undefined)));
        if (!start) {
          unparsed++;
          continue;
        }
        if (dayNum(start.date) > todayNum) {
          for (const p of pids) of(p).excluded.push({ handle: r.handle, reason: 'future-dated' });
          continue;
        }
        if (status && /cancel/i.test(status)) {
          for (const p of pids) of(p).cancelled++;
          continue;
        }
        // Who declined: a calendar attendee line marked DECLINED, or a declined status for everyone on the row.
        const declinedBy = new Set<string>();
        if (ics) {
          for (const a of ics.attendees) {
            if (!/PARTSTAT=DECLINED/i.test(a.params)) continue;
            const pid = personOf(a.value.replace(/^mailto:/i, ''));
            if (pid) declinedBy.add(pid);
          }
        } else if (status && /declin/i.test(status)) pids.forEach((p) => declinedBy.add(p));
        const timed = start.secs != null && end?.secs != null && end.date === start.date && end.secs > start.secs;
        const minutes = timed ? Math.round((end!.secs! - start.secs!) / 60) : null;
        const allDay = start.secs == null;
        for (const p of pids) {
          const d = of(p);
          if (declinedBy.has(p)) {
            d.declined++;
            continue;
          }
          const day = dayNum(start.date);
          d.days.add(day);
          d.scheduled.push({
            handle: r.handle,
            start: fmtStamp(start),
            end: end ? fmtStamp(end) : null,
            minutes,
            ...(allDay ? { all_day: true as const } : {}),
            title: short(get(t.title ?? (ics ? 'SUMMARY' : undefined))),
            ...(timed ? { _day: day, _from: start.secs! / 60, _to: end!.secs! / 60 } : {}),
          });
        }
        allDays.push(dayNum(start.date));
      } else if (role.ledger === 'reported') {
        const date = parseStamp(get(t.date ?? t.start));
        const hours = parseHours(get(t.hours), t.hours);
        if (!date || hours === null) {
          unparsed++;
          continue;
        }
        const billable = t.billable ? TRUE_WORDS.test(get(t.billable)?.trim() ?? '') : undefined;
        const sub = parseStamp(get(t.submitted));
        const appr = parseStamp(get(t.approved));
        const periodEnd = parseStamp(get(t.period_end));
        for (const p of pids) {
          of(p).reported.push({
            handle: r.handle,
            date: date.date,
            hours,
            work_item: short(workItem),
            status: short(status, 30),
            billable,
            submitted: sub ? fmtStamp(sub) : undefined,
            approved: appr ? fmtStamp(appr) : undefined,
            _period_end: periodEnd?.date,
          });
        }
        allDays.push(dayNum(date.date));
      } else if (role.ledger === 'planned') {
        const from = parseStamp(get(t.start ?? t.date));
        if (!from) {
          unparsed++;
          continue;
        }
        const to = parseStamp(get(t.end)) ?? from;
        const created = parseStamp(get(t.created));
        const modified = parseStamp(get(t.modified));
        for (const p of pids) {
          const d = of(p);
          d.days.add(dayNum(from.date));
          d.planned.push({
            handle: r.handle,
            from: from.date,
            to: to.date < from.date ? from.date : to.date,
            hours: parseHours(get(t.hours), t.hours),
            work_item: short(workItem),
            status: short(status, 30),
            created: created ? fmtStamp(created) : undefined,
            modified: modified ? fmtStamp(modified) : undefined,
          });
        }
        allDays.push(dayNum(from.date));
      } else {
        const stamp = parseStamp(get(t.date ?? t.start ?? t.created ?? t.modified));
        if (!stamp) {
          unparsed++;
          continue;
        }
        if (dayNum(stamp.date) > todayNum) {
          for (const p of pids) of(p).excluded.push({ handle: r.handle, reason: 'future-dated' });
          continue;
        }
        for (const p of pids) {
          const d = of(p);
          d.days.add(dayNum(stamp.date));
          d.events.push({ handle: r.handle, tool: f.id, t: absSecs(stamp), stamp });
        }
        allDays.push(dayNum(stamp.date));
      }
    }
  }

  // The observation window: every dated record up to today.
  const inWindow = allDays.filter((d) => d <= todayNum);
  const windowFrom = inWindow.length ? minOf(inWindow) : null;
  const windowTo = inWindow.length ? maxOf(inWindow) : null;
  const workdays: number[] = [];
  if (windowFrom != null && windowTo != null) for (let d = windowFrom; d <= windowTo; d++) if (isWorkday(d)) workdays.push(d);

  const timelines: Json[] = [];
  const summaries: Json[] = [];
  const reportedOut = new Map<string, { handle: string; hours: number; work_item?: string }[]>();
  const densities = { dense: 0, sparse: 0 };

  for (const person of people) {
    const d = data.get(person.person_id);
    if (!d) continue;

    // --- Reported layer: clean (duplicates, negatives, future, over 16 h a day), keep the rest.
    const dupKeys = new Map<string, Reported>();
    let duplicates = 0;
    for (const e of d.reported) {
      const key = `${e.date}|${e.work_item ?? ''}|${e.hours}`;
      if (dupKeys.has(key)) {
        duplicates++;
        d.excluded.push({ handle: dupKeys.get(key)!.handle, reason: 'duplicate (kept the later row)' });
      }
      dupKeys.set(key, e);
    }
    let negative = 0;
    let reported = [...dupKeys.values()].filter((e) => {
      if (e.hours < 0) {
        negative++;
        d.excluded.push({ handle: e.handle, reason: 'negative hours' });
        return false;
      }
      if (dayNum(e.date) > todayNum) {
        d.excluded.push({ handle: e.handle, reason: 'future-dated' });
        return false;
      }
      return true;
    });
    const perDay = new Map<string, number>();
    for (const e of reported) perDay.set(e.date, (perDay.get(e.date) ?? 0) + e.hours);
    const overDays = new Set([...perDay].filter(([, h]) => h > 16).map(([day]) => day));
    if (overDays.size) {
      reported = reported.filter((e) => {
        if (!overDays.has(e.date)) return true;
        d.excluded.push({ handle: e.handle, reason: 'person-day over 16 logged hours' });
        return false;
      });
    }
    for (const e of reported) d.days.add(dayNum(e.date));
    reportedOut.set(
      person.person_id,
      reported.map((e) => ({ handle: e.handle, hours: e.hours, work_item: e.work_item })),
    );

    // --- Scheduled layer: overlaps, meeting hours (overlap counted once), free blocks.
    const timed = d.scheduled.filter((s) => s._day != null).sort((a, b) => a._day! - b._day! || a._from! - b._from!);
    const overlaps: { handles: [string, string]; minutes: number }[] = [];
    let overlapCount = 0;
    let overlapMinutes = 0;
    const byDay = new Map<number, Scheduled[]>();
    for (const s of timed) byDay.set(s._day!, [...(byDay.get(s._day!) ?? []), s]);
    for (const list of byDay.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length && list[j]._from! < list[i]._to!; j++) {
          const m = Math.min(list[i]._to!, list[j]._to!) - list[j]._from!;
          overlapCount++;
          overlapMinutes += m;
          if (overlaps.length < MAX_OVERLAPS_KEPT) overlaps.push({ handles: [list[i].handle, list[j].handle], minutes: Math.round(m) });
        }
      }
    }
    const meetingMinutesByDay = new Map<number, number>();
    for (const [day, list] of byDay) meetingMinutesByDay.set(day, unionMinutes(list.map((s) => [s._from!, s._to!])));
    const freeBlocks: number[] = [];
    if (timed.length) {
      for (const day of workdays) {
        const busy = (byDay.get(day) ?? [])
          .map((s) => [Math.max(s._from!, WORKDAY_FROM), Math.min(s._to!, WORKDAY_TO)] as [number, number])
          .filter(([a, b]) => b > a)
          .sort((a, b) => a[0] - b[0]);
        let cursor = WORKDAY_FROM;
        let blocks = 0;
        for (const [a, b] of busy) {
          if (a - cursor >= 60) blocks++;
          cursor = Math.max(cursor, b);
        }
        if (WORKDAY_TO - cursor >= 60) blocks++;
        freeBlocks.push(blocks);
      }
    }

    // --- Planned layer: hours spread evenly over the booking's working days.
    const plannedByWeekItem = new Map<string, number>();
    const plannedByWeek = new Map<string, number>();
    const plannedItems = new Set<string>();
    let plannedTotal = 0;
    for (const b of d.planned) {
      if (b.work_item) plannedItems.add(b.work_item);
      if (b.hours == null || b.hours <= 0) continue;
      const days: number[] = [];
      for (let n = dayNum(b.from); n <= dayNum(b.to); n++) if (isWorkday(n)) days.push(n);
      if (!days.length) days.push(dayNum(b.from));
      plannedTotal += b.hours;
      for (const n of days) {
        const wk = isoWeek(dateOf(n));
        const share = b.hours / days.length;
        plannedByWeek.set(wk, (plannedByWeek.get(wk) ?? 0) + share);
        const k = `${wk}|${b.work_item ?? ''}`;
        plannedByWeekItem.set(k, (plannedByWeekItem.get(k) ?? 0) + share);
      }
    }

    // --- Events: activity frames (dwell capping, session gaps, interruption merge).
    const events = [...d.events].sort((a, b) => a.t - b.t);
    const gaps: number[] = [];
    for (let i = 1; i < events.length; i++) gaps.push(events[i].t - events[i - 1].t);
    const dense = gaps.length ? (quantile(gaps, 0.5) ?? Infinity) < 120 : false;
    if (events.length) densities[dense ? 'dense' : 'sparse']++;
    const D = dense ? 90 : 300;
    const G = dense ? 300 : 1800;
    const F = 20;
    let frames: Frame[] = [];
    let cur: Frame | null = null;
    let sessionGaps = 0;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      const gap = i ? e.t - events[i - 1].t : Infinity;
      const newSession = gap > G;
      if (cur && !newSession) cur.active_seconds += Math.min(gap, D);
      if (newSession && i) sessionGaps++;
      if (!cur || newSession || e.tool !== cur.tool) {
        cur = {
          tool: e.tool,
          start: fmtStamp(e.stamp),
          end: fmtStamp(e.stamp),
          active_seconds: 0,
          events: 0,
          _from: e.t,
          _to: e.t,
          _session: newSession,
        };
        frames.push(cur);
      }
      cur.events++;
      cur.end = fmtStamp(e.stamp);
      cur._to = e.t;
    }
    // A → B → A, with B at most F seconds and no session break: B becomes an interruption of A.
    const merged: Frame[] = [];
    for (let i = 0; i < frames.length; i++) {
      const a = merged[merged.length - 1];
      const b = frames[i];
      const c = frames[i + 1];
      if (a && c && !b._session && !c._session && a.tool === c.tool && b.tool !== a.tool && b._to - b._from + b.active_seconds <= F) {
        a.interruptions = [...(a.interruptions ?? []), { tool: b.tool, seconds: b._to - b._from + b.active_seconds }];
        a.active_seconds += c.active_seconds;
        a.events += c.events;
        a.end = c.end;
        a._to = c._to;
        i++;
        continue;
      }
      merged.push(b);
    }
    frames = merged;
    const activeByWeek = new Map<string, number>();
    for (const fr of frames) {
      const wk = isoWeek(fr.start.slice(0, 10));
      activeByWeek.set(wk, (activeByWeek.get(wk) ?? 0) + fr.active_seconds / 3600);
    }

    // --- Coverage gaps: runs of working days with no record in any layer.
    const coverageGaps: { from: string; to: string; workdays: number }[] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length) coverageGaps.push({ from: dateOf(run[0]), to: dateOf(run[run.length - 1]), workdays: run.length });
      run = [];
    };
    for (const day of workdays) {
      if (d.days.has(day)) flush();
      else run.push(day);
    }
    flush();

    // --- Weekly and per-item totals.
    const weeks = new Map<string, { scheduled_h: number; meetings: number; reported_h: number; billable_h: number; planned_h: number; active_h: number }>();
    const week = (wk: string) => {
      let w = weeks.get(wk);
      if (!w) {
        w = { scheduled_h: 0, meetings: 0, reported_h: 0, billable_h: 0, planned_h: 0, active_h: 0 };
        weeks.set(wk, w);
      }
      return w;
    };
    for (const [day, mins] of meetingMinutesByDay) week(isoWeek(dateOf(day))).scheduled_h += mins / 60;
    for (const s of timed) week(isoWeek(dateOf(s._day!))).meetings++;
    const reportedByWeekItem = new Map<string, number>();
    const itemTotals = new Map<string, { reported_h: number; planned_h: number }>();
    const itemsPerDay = new Map<string, Set<string>>();
    let billableTotal = 0;
    let hasBillable = false;
    for (const e of reported) {
      const wk = isoWeek(e.date);
      week(wk).reported_h += e.hours;
      if (e.billable !== undefined) hasBillable = true;
      if (e.billable) {
        week(wk).billable_h += e.hours;
        billableTotal += e.hours;
      }
      const k = `${wk}|${e.work_item ?? ''}`;
      reportedByWeekItem.set(k, (reportedByWeekItem.get(k) ?? 0) + e.hours);
      const item = e.work_item ?? '(no work item)';
      const it = itemTotals.get(item) ?? { reported_h: 0, planned_h: 0 };
      it.reported_h += e.hours;
      itemTotals.set(item, it);
      if (e.work_item) itemsPerDay.set(e.date, (itemsPerDay.get(e.date) ?? new Set()).add(e.work_item));
    }
    for (const [wk, h] of plannedByWeek) week(wk).planned_h += h;
    for (const b of d.planned) {
      if (b.hours == null || b.hours <= 0) continue;
      const item = b.work_item ?? '(no work item)';
      const it = itemTotals.get(item) ?? { reported_h: 0, planned_h: 0 };
      it.planned_h += b.hours;
      itemTotals.set(item, it);
    }
    for (const [wk, h] of activeByWeek) week(wk).active_h += h;

    // Booking-to-logged gap on the same work items, per person-week; both directions kept.
    let plannedNotLogged = 0;
    let loggedNotPlanned = 0;
    for (const k of new Set([...plannedByWeekItem.keys(), ...reportedByWeekItem.keys()])) {
      const gap = (plannedByWeekItem.get(k) ?? 0) - (reportedByWeekItem.get(k) ?? 0);
      if (gap > 0) plannedNotLogged += gap;
      else loggedNotPlanned -= gap;
    }
    const reportedTotal = reported.reduce((a, e) => a + e.hours, 0);
    const unplannedHours = d.planned.length
      ? reported.filter((e) => !e.work_item || !plannedItems.has(e.work_item)).reduce((a, e) => a + e.hours, 0)
      : null;

    // Delays, in working days.
    const submission: number[] = [];
    const approval: number[] = [];
    let rejected = 0;
    for (const e of reported) {
      if (e.status && /reject/i.test(e.status)) rejected++;
      if (e.submitted) submission.push(workdaysBetween(e._period_end ?? e.date, e.submitted.slice(0, 10)));
      if (e.submitted && e.approved) approval.push(workdaysBetween(e.submitted.slice(0, 10), e.approved.slice(0, 10)));
    }
    const lead: number[] = [];
    let changed = 0;
    let withModified = 0;
    for (const b of d.planned) {
      if (b.created) lead.push(workdaysBetween(b.created.slice(0, 10), b.from));
      if (b.modified) {
        withModified++;
        const before = workdaysBetween(b.modified.slice(0, 10), b.from);
        if (before >= 0 && before <= 2 && (!b.created || b.created.slice(0, 16) !== b.modified.slice(0, 16))) changed++;
      }
    }

    const loggedDays = new Set(reported.map((e) => dayNum(e.date)).filter(isWorkday));
    const activeDays = [...d.days].filter(isWorkday);
    const switching = [...itemsPerDay.values()].map((s) => s.size);
    const items = [...itemTotals.entries()].sort((a, b) => b[1].reported_h + b[1].planned_h - (a[1].reported_h + a[1].planned_h));
    const topItems = items.slice(0, 12);
    const rest = items.slice(12);

    timelines.push(
      compact({
        person_id: person.person_id,
        team_id: person.team_id,
        scheduled: d.scheduled,
        declined_events_excluded: d.declined,
        cancelled_events_excluded: d.cancelled,
        reported: reported.map(({ _period_end, ...e }) => ({ ...e, hours: round(e.hours) })),
        planned: d.planned,
        activity_frames: frames.slice(0, MAX_FRAMES_KEPT),
        ...(frames.length > MAX_FRAMES_KEPT ? { activity_frames_not_listed: frames.length - MAX_FRAMES_KEPT } : {}),
        session_gaps: events.length ? sessionGaps : undefined,
        coverage_gaps: coverageGaps,
        overlaps,
        ...(overlapCount > overlaps.length ? { overlaps_not_listed: overlapCount - overlaps.length } : {}),
        excluded_records: d.excluded,
      }),
    );

    summaries.push(
      compact({
        person_id: person.person_id,
        team_id: person.team_id,
        workdays_in_window: workdays.length,
        active_workdays: activeDays.length,
        workdays_with_logged_hours: reported.length ? loggedDays.size : undefined,
        time_entry_coverage: reported.length && workdays.length ? round(loggedDays.size / workdays.length) : undefined,
        totals: {
          scheduled_hours_overlap_counted_once: timed.length ? round([...meetingMinutesByDay.values()].reduce((a, b) => a + b, 0) / 60) : undefined,
          scheduled_events: d.scheduled.length || undefined,
          all_day_events: d.scheduled.filter((s) => s.all_day).length || undefined,
          declined_events_excluded: d.declined || undefined,
          cancelled_events_excluded: d.cancelled || undefined,
          reported_hours: reported.length ? round(reportedTotal) : undefined,
          time_entries: reported.length || undefined,
          billable_hours: hasBillable ? round(billableTotal) : undefined,
          planned_hours: d.planned.length ? round(plannedTotal) : undefined,
          bookings: d.planned.length || undefined,
          active_hours_from_events: events.length ? round(frames.reduce((a, f) => a + f.active_seconds, 0) / 3600) : undefined,
          events: events.length || undefined,
        },
        overlapping_events: overlapCount ? { pairs: overlapCount, minutes: Math.round(overlapMinutes) } : undefined,
        cleaning: {
          duplicate_time_entries: duplicates || undefined,
          negative_hours_rows: negative || undefined,
          person_days_over_16h: overDays.size || undefined,
          future_dated: d.excluded.filter((x) => x.reason === 'future-dated').length || undefined,
        },
        booking_vs_logged: d.planned.length && reported.length
          ? {
              planned_not_logged_hours: round(plannedNotLogged),
              logged_not_planned_hours: round(loggedNotPlanned),
              unplanned_share_of_logged: unplannedHours != null && reportedTotal ? round(unplannedHours / reportedTotal) : undefined,
            }
          : undefined,
        work_item_switching: switching.length
          ? { median_per_day: quantile(switching, 0.5), share_of_days_with_4_or_more: round(switching.filter((n) => n >= 4).length / switching.length), days: switching.length }
          : undefined,
        calendar_fragmentation: freeBlocks.length ? { median_free_60min_blocks_per_workday: quantile(freeBlocks, 0.5), workdays: freeBlocks.length } : undefined,
        delays_working_days: {
          timesheet_submission: dist(submission),
          timesheet_approval: dist(approval),
          booking_lead_time: dist(lead),
          late_booking_change_share: withModified ? round(changed / withModified) : undefined,
          rejected_time_entries: rejected || undefined,
        },
        coverage_gaps: coverageGaps.length ? { count: coverageGaps.length, workdays: coverageGaps.reduce((a, g) => a + g.workdays, 0) } : undefined,
        weeks: [...weeks.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([wk, w]) =>
            compact({
              week: wk,
              scheduled_h: w.scheduled_h ? round(w.scheduled_h, 1) : undefined,
              meetings: w.meetings || undefined,
              reported_h: w.reported_h ? round(w.reported_h, 1) : undefined,
              billable_h: w.billable_h ? round(w.billable_h, 1) : undefined,
              planned_h: w.planned_h ? round(w.planned_h, 1) : undefined,
              active_h: w.active_h ? round(w.active_h, 1) : undefined,
            }),
          ),
        work_items: [
          ...topItems.map(([item, v]) => compact({ work_item: item, reported_h: v.reported_h ? round(v.reported_h, 1) : undefined, planned_h: v.planned_h ? round(v.planned_h, 1) : undefined })),
          ...(rest.length
            ? [
                {
                  work_item: `(${rest.length} other work items)`,
                  reported_h: round(rest.reduce((a, [, v]) => a + v.reported_h, 0), 1),
                  planned_h: round(rest.reduce((a, [, v]) => a + v.planned_h, 0), 1),
                },
              ]
            : []),
        ],
      }),
    );
  }

  const parameters: Json = compact({
    built_by: 'code, from every record (not the AI): layers, overlaps, coverage gaps and activity frames follow Section 4.3',
    observation_window: windowFrom != null && windowTo != null ? { from: dateOf(windowFrom), to: dateOf(windowTo), workdays: workdays.length } : undefined,
    working_days: 'Monday to Friday; holidays and leave are not known to the code',
    times: 'Read as written, with no time-zone conversion',
    workday_hours_for_fragmentation: '09:00 to 17:00',
    activity_frames: densities.dense || densities.sparse
      ? {
          dense_streams: { people: densities.dense, dwell_cap_seconds: 90, session_gap_seconds: 300 },
          sparse_streams: { people: densities.sparse, dwell_cap_seconds: 300, session_gap_seconds: 1800 },
          interruption_merge_seconds: 20,
          why: 'A stream whose median gap between events is under 2 minutes is treated as dense telemetry; others as coarser logs.',
        }
      : 'No file was a stream of timestamped events, so the activity-frame rules did not apply.',
    planned_hours: "Spread evenly over each booking's working days",
    records_with_unreadable_dates_or_hours: unparsed || undefined,
  });

  return { timelines, summaries, parameters, reported: reportedOut };
}

function minOf(values: number[]): number {
  let lo = Infinity;
  for (const v of values) if (v < lo) lo = v;
  return lo;
}

function maxOf(values: number[]): number {
  let hi = -Infinity;
  for (const v of values) if (v > hi) hi = v;
  return hi;
}
