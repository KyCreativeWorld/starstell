/** Pure helpers for the Solutions tab: kinds, timing and value ranges read from report text. */
import type { SolutionOption } from '../report/types';
import type { SolutionRow } from '../report/solutions';

export type SolutionKind = 'ai' | 'process' | 'reskilling' | 'other';

/** Sorts a solution into a filter group from its "type" text (falls back to its name). */
export function solutionKind(o: SolutionOption): SolutionKind {
  const t = `${o.type ?? ''} ${o.type ? '' : o.name}`.toLowerCase();
  if (/reskill|upskill|training|coaching|hiring|\bhire\b|staffing|headcount/.test(t)) return 'reskilling';
  if (/\bai\b|copilot|co-pilot|automat|machine learning|\bml\b|llm|chatbot|\bagent|\bgpt|generative|\brpa\b/.test(t)) return 'ai';
  if (/process|workflow|redesign|handoff|hand-off|policy|standard|template|checklist/.test(t)) return 'process';
  return 'other';
}

/** Days a duration text stands for, using the top of any range ("2–4 weeks" → 28). */
export function durationDays(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase().replace(/,/g, '');
  const m = /(\d+(?:\.\d+)?)(?:\s*(?:–|—|-|to)\s*(\d+(?:\.\d+)?))?\s*(days?|d\b|weeks?|wks?|w\b|months?|mos?\b|quarters?|years?|yrs?)/.exec(t);
  if (!m) {
    if (/\ba (?:few )?days?\b/.test(t)) return 7;
    if (/\ba week\b/.test(t)) return 7;
    if (/\ba month\b/.test(t)) return 30;
    if (/\ba quarter\b/.test(t)) return 90;
    return undefined;
  }
  const n = parseFloat(m[2] ?? m[1]);
  if (!Number.isFinite(n)) return undefined;
  const unit = m[3];
  if (unit.startsWith('d')) return n;
  if (unit.startsWith('w')) return n * 7;
  if (unit.startsWith('mo')) return n * 30;
  if (unit.startsWith('q')) return n * 90;
  return n * 365;
}

export type Phase = 'p30' | 'p60' | 'p90' | 'later' | 'unknown';

export const PHASES: { key: Phase; label: string }[] = [
  { key: 'p30', label: 'Days 0–30' },
  { key: 'p60', label: 'Days 31–60' },
  { key: 'p90', label: 'Days 61–90' },
  { key: 'later', label: 'After day 90' },
  { key: 'unknown', label: 'Timing not stated' },
];

/** Roadmap column for a solution, from its time-to-implement (or effort) text. */
export function phaseOf(o: SolutionOption): { phase: Phase; timing?: string } {
  for (const text of [o.implementationTime, o.effort]) {
    const d = durationDays(text);
    if (d === undefined) continue;
    const phase: Phase = d <= 30 ? 'p30' : d <= 60 ? 'p60' : d <= 90 ? 'p90' : 'later';
    return { phase, timing: text };
  }
  return { phase: 'unknown' };
}

export function roadmap(rows: SolutionRow[]): Record<Phase, { row: SolutionRow; timing?: string }[]> {
  const out: Record<Phase, { row: SolutionRow; timing?: string }[]> = { p30: [], p60: [], p90: [], later: [], unknown: [] };
  for (const row of rows) {
    const { phase, timing } = phaseOf(row.option);
    out[phase].push({ row, timing });
  }
  return out;
}

/** A signed dollar amount like "-$1,200", "$1.2M" or "45k". */
function money(text: string): number | undefined {
  const t = text.replace(/,/g, '').trim();
  const m = /(-|−)?\s*\$?\s*(-|−)?(\d+(?:\.\d+)?)\s*(k|mm|m|million|b|billion)?\b/i.exec(t);
  if (!m) return undefined;
  let n = parseFloat(m[3]);
  const s = (m[4] ?? '').toLowerCase();
  if (s === 'k') n *= 1e3;
  else if (s === 'm' || s === 'mm' || s === 'million') n *= 1e6;
  else if (s === 'b' || s === 'billion') n *= 1e9;
  return m[1] || m[2] ? -n : n;
}

export interface ValueRange {
  label: string;
  low: number;
  base: number;
  high: number;
}

/**
 * A low / base / high value range from the option's rows, when the report
 * gives one (e.g. "3-year NPV (P10 / P50 / P90)": "$-4,000 / $12,000 / $30,000").
 */
export function valueRange(o: SolutionOption): ValueRange | undefined {
  for (const r of o.rows) {
    if (!/p10|p50|p90|low|base|high|range|worst|best/i.test(r.label)) continue;
    const parts = r.value.split(/\s+\/\s+|\s*\|\s*|;\s*/).map(money);
    if (parts.length !== 3 || parts.some((n) => n === undefined)) continue;
    const [low, base, high] = parts as number[];
    if (!(low <= base && base <= high)) continue;
    const label = /npv/i.test(r.label) ? '3-year net value' : r.label.replace(/\s*\(.*\)\s*/, '').trim() || 'Value range';
    return { label, low, base, high };
  }
  return undefined;
}
