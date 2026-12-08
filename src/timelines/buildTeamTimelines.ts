/**
 * Team-level timelines from a full audit's own outputs, for the Timelines tab:
 *
 *   Calendar load    Step 1's scheduled layer (calendar events with their stated
 *                    start and end): for each 30-minute slot of the workday, the
 *                    share of a team with something on the calendar, averaged
 *                    over the weekdays the calendar data covers.
 *   Allocation       Step 4's time_allocation: hours by task type, including the
 *                    Unclassified and unbooked buckets, as shares of capacity.
 *
 * Only team totals are kept: people are counted, never listed, and teams
 * smaller than MIN_TEAM_SIZE are left out (as the engine's cohort rule does).
 * Nothing here is estimated: a slot, team or category with no data is absent.
 */
import type { DriveFile } from '../audit/googleDrive.types';
import type { AllocationShare, TeamTimeline, TeamTimelines } from '../report/types';

export const MIN_TEAM_SIZE = 5;
export const DAY_START = 7 * 60;
export const DAY_END = 19 * 60;
export const SLOT_MINUTES = 30;
const SLOTS = (DAY_END - DAY_START) / SLOT_MINUTES;

/** Step 1 puts people without a team under this name in Step 4. */
const NO_TEAM = '(no team in the data)';

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** A step's saved output, from the run's phase files. */
export function stepOutput(files: DriveFile[], step: number): Json | null {
  const f = files.find((x) => new RegExp(`^phase_\\d+_step_${step}_output\\.json$`).test(x.name));
  if (!f || typeof f.content !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(f.content);
    return isObj(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** "2026-09-02T09:30:00-07:00" or "2026-09-02 09:30" → date and minutes after midnight, as written (no time zone shift). */
function readStamp(v: unknown, dateHint: string | null): { date: string; minutes: number } | null {
  const s = str(v);
  if (!s) return null;
  const full = /(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})/.exec(s);
  if (full) return { date: full[1], minutes: Number(full[2]) * 60 + Number(full[3]) };
  const time = /^(\d{1,2}):(\d{2})/.exec(s);
  if (time && dateHint) return { date: dateHint, minutes: Number(time[1]) * 60 + Number(time[2]) };
  return null;
}

/** A scheduled entry's start and end, whatever the model named the fields. */
function eventSpan(e: Json): { date: string; start: number; end: number } | null {
  const keys = Object.keys(e);
  const pick = (re: RegExp) => keys.find((k) => re.test(k));
  const dateHint = str(e[pick(/^(date|day)$/i) ?? '']) ?? null;
  const start = readStamp(e[pick(/^(start|starts?_?at|start_?time|dtstart|begin)/i) ?? ''], dateHint);
  const end = readStamp(e[pick(/^(end|ends?_?at|end_?time|dtend|finish)/i) ?? ''], start?.date ?? dateHint);
  if (!start || !end || end.date !== start.date || end.minutes <= start.minutes) return null;
  // All-day entries say nothing about the time of day.
  if (end.minutes - start.minutes >= 12 * 60) return null;
  return { date: start.date, start: start.minutes, end: end.minutes };
}

const isWeekday = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d !== 0 && d !== 6;
};

/** The workday slots an event covers. */
function slotsOf(start: number, end: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < SLOTS; i++) {
    const s = DAY_START + i * SLOT_MINUTES;
    if (start < s + SLOT_MINUTES && end > s) out.push(i);
  }
  return out;
}

/** Share of `people` with a calendar event per slot, over `days` weekdays. */
function loadFor(busy: Map<string, Set<number>[]>, people: string[], days: number): number[] | undefined {
  if (!days || !people.length) return undefined;
  const counts = new Array<number>(SLOTS).fill(0);
  for (const p of people) {
    for (const daySlots of busy.get(p) ?? []) for (const i of daySlots) counts[i]++;
  }
  if (!counts.some((n) => n > 0)) return undefined;
  return counts.map((n) => Math.round((n / (people.length * days)) * 1000) / 1000);
}

/**
 * Builds the timelines from Step 1's and Step 4's outputs. Returns null when
 * neither has anything usable (e.g. the data had no calendar and Step 4 didn't run).
 */
export function buildTeamTimelines(step1: Json | null, step4: Json | null): TeamTimelines | null {
  // Who is in which team, from Step 1's people list.
  const teamOf = new Map<string, string>();
  for (const p of arr(step1?.people)) {
    if (!isObj(p)) continue;
    const id = str(p.person_id);
    if (id) teamOf.set(id, str(p.team_id) ?? NO_TEAM);
  }
  const members = new Map<string, string[]>();
  for (const [person, team] of teamOf) members.set(team, [...(members.get(team) ?? []), person]);

  // Calendar: each person's busy slots per weekday (overlapping events count once).
  const byPersonDay = new Map<string, Map<string, Set<number>>>();
  const dates = new Set<string>();
  for (const t of arr(step1?.timelines)) {
    if (!isObj(t)) continue;
    const person = str(t.person_id);
    if (!person) continue;
    for (const e of arr(t.scheduled)) {
      if (!isObj(e)) continue;
      const span = eventSpan(e);
      if (!span || !isWeekday(span.date)) continue;
      dates.add(span.date);
      const days = byPersonDay.get(person) ?? new Map<string, Set<number>>();
      const set = days.get(span.date) ?? new Set<number>();
      for (const i of slotsOf(span.start, span.end)) set.add(i);
      days.set(span.date, set);
      byPersonDay.set(person, days);
    }
  }
  const busy = new Map([...byPersonDay].map(([p, days]) => [p, [...days.values()]]));
  const workdays = dates.size;
  const sortedDates = [...dates].sort();

  // Allocation: Step 4's time_allocation, by team.
  const allocation = new Map<string, { shares: AllocationShare[]; low: boolean; ofCapacity: boolean }>();
  for (const row of arr(step4?.time_allocation)) {
    if (!isObj(row)) continue;
    const team = str(row.team_id);
    const category = str(row.category)?.toLowerCase().replace(/\s+/g, '_');
    const hours = num(row.hours);
    if (!team || !category || hours === null || hours < 0) continue;
    const entry = allocation.get(team) ?? { shares: [], low: false, ofCapacity: true };
    const share = num(row.share_of_capacity);
    if (share === null) entry.ofCapacity = false;
    entry.shares.push({ category, hours, share: share ?? 0 });
    entry.low ||= row.low_confidence === true;
    allocation.set(team, entry);
  }
  // Where capacity wasn't given, shares are of the team's logged hours (unbooked can't be shown then).
  let shareOf: TeamTimelines['shareOf'] = 'capacity';
  for (const entry of allocation.values()) {
    if (entry.ofCapacity) continue;
    shareOf = 'logged';
    entry.shares = entry.shares.filter((s) => s.category !== 'unbooked');
    const total = entry.shares.reduce((a, s) => a + s.hours, 0);
    for (const s of entry.shares) s.share = total ? s.hours / total : 0;
  }
  if (shareOf === 'logged') {
    // Keep one basis across teams so the bars compare.
    for (const entry of allocation.values()) {
      if (!entry.ofCapacity) continue;
      entry.shares = entry.shares.filter((s) => s.category !== 'unbooked');
      const total = entry.shares.reduce((a, s) => a + s.hours, 0);
      for (const s of entry.shares) s.share = total ? s.hours / total : 0;
    }
  }

  // Teams, smallest left out. Step 4 can only name teams Step 1 found, but count both.
  const names = new Set([...members.keys(), ...allocation.keys()]);
  const teams: TeamTimeline[] = [];
  let hiddenTeams = 0;
  for (const name of names) {
    const people = members.get(name)?.length ?? 0;
    if (people < MIN_TEAM_SIZE) {
      hiddenTeams++;
      continue;
    }
    const alloc = allocation.get(name);
    const team: TeamTimeline = {
      name: name === NO_TEAM ? 'No team in the data' : name,
      people,
      calendarLoad: loadFor(busy, members.get(name) ?? [], workdays),
      allocation: alloc?.shares.length ? [...alloc.shares].sort((a, b) => b.hours - a.hours) : undefined,
      lowConfidence: alloc?.low || undefined,
    };
    if (team.calendarLoad || team.allocation) teams.push(team);
  }
  teams.sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));

  const everyone = [...teamOf.keys()];
  const company =
    everyone.length >= MIN_TEAM_SIZE ? { people: everyone.length, calendarLoad: loadFor(busy, everyone, workdays) } : undefined;
  if (!teams.length && !company?.calendarLoad) return null;

  return {
    dayStart: DAY_START,
    dayEnd: DAY_END,
    slotMinutes: SLOT_MINUTES,
    workdays,
    window: sortedDates.length ? { from: sortedDates[0], to: sortedDates[sortedDates.length - 1] } : undefined,
    minTeamSize: MIN_TEAM_SIZE,
    hiddenTeams,
    shareOf,
    company,
    teams,
  };
}
