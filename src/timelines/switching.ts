/**
 * Task-switching measures for a group of day timelines (one per person).
 * A "switch" is moving from one task to a different one (a new block whose
 * kind or label differs from the one before; lunch itself is not a switch).
 */
import type { DayBlock } from '../employees/dayTimeline';

/** Pieces of work shorter than this count as fragmented time. */
export const SHORT_PIECE_MINUTES = 30;

/** Simple, stated limits for the team status badge. */
export const SWITCH_LIMITS = {
  /** Switches per person per day. */
  watch: 11,
  overloaded: 12.5,
  /** Share of the day in short pieces (0–1). */
  fragmentedWatch: 0.15,
  fragmentedOverloaded: 0.2,
};

export type SwitchStatus = 'Healthy' | 'Watch' | 'Overloaded';

export interface SwitchMetrics {
  people: number;
  /** Average switches per person per day. */
  switchesPerDay: number;
  /** Average switches per worked hour. */
  switchesPerHour: number;
  /** Average length of a focused-work stretch, in minutes. */
  avgFocusBlock: number | null;
  /** Share of worked minutes spent in pieces under SHORT_PIECE_MINUTES (0–1). */
  fragmentedShare: number;
  status: SwitchStatus;
}

/** Joins back-to-back blocks of the same task (e.g. split only by lunch). */
function tasks(blocks: DayBlock[]): { kind: DayBlock['kind']; minutes: number }[] {
  const out: { kind: DayBlock['kind']; label: string; minutes: number }[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === b.kind && prev.label === b.label) prev.minutes += b.end - b.start;
    else out.push({ kind: b.kind, label: b.label, minutes: b.end - b.start });
  }
  return out;
}

export function statusFor(switchesPerDay: number, fragmentedShare: number): SwitchStatus {
  if (switchesPerDay > SWITCH_LIMITS.overloaded || fragmentedShare > SWITCH_LIMITS.fragmentedOverloaded) return 'Overloaded';
  if (switchesPerDay > SWITCH_LIMITS.watch || fragmentedShare > SWITCH_LIMITS.fragmentedWatch) return 'Watch';
  return 'Healthy';
}

export function switchMetrics(days: DayBlock[][]): SwitchMetrics | null {
  if (!days.length) return null;
  let switches = 0;
  let worked = 0;
  let fragmented = 0;
  let focusMinutes = 0;
  let focusCount = 0;
  for (const d of days) {
    const t = tasks(d);
    switches += Math.max(0, t.length - 1);
    for (const x of t) {
      worked += x.minutes;
      if (x.minutes < SHORT_PIECE_MINUTES) fragmented += x.minutes;
      if (x.kind === 'focus') {
        focusMinutes += x.minutes;
        focusCount += 1;
      }
    }
  }
  const switchesPerDay = switches / days.length;
  const fragmentedShare = worked ? fragmented / worked : 0;
  return {
    people: days.length,
    switchesPerDay,
    switchesPerHour: worked ? switches / (worked / 60) : 0,
    avgFocusBlock: focusCount ? focusMinutes / focusCount : null,
    fragmentedShare,
    status: statusFor(switchesPerDay, fragmentedShare),
  };
}
