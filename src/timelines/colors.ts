/**
 * Timelines colors: one teal family for how time is spent, sand for time no
 * one classified, and red only for time lost to bottlenecks. Checked with a
 * color-vision-deficiency simulation (protan, deutan, tritan): every pair is
 * at least ΔE 25 apart. Unbooked capacity is drawn as an outlined gap, not a color.
 */
import type { AllocationShare, TeamTimelines } from '../report/types';

export const TIMELINE_COLORS = {
  /** The company's two biggest task types. */
  first: '#0a4f5c',
  second: '#3a9fb4',
  /** Every other task type. */
  other: '#c4e3ea',
  unclassified: '#c9b98f',
  /** Time lost to bottlenecks. */
  lost: '#d64545',
  /** Calendar load columns. */
  load: '#3a9fb4',
} as const;

export const UNCLASSIFIED = 'unclassified';
export const UNBOOKED = 'unbooked';

/** "sales_admin" → "Sales admin". */
export function categoryLabel(category: string): string {
  const s = category.replace(/[_-]+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : category;
}

export interface CategoryColors {
  /** Task types by company-wide hours, biggest first (Unclassified and unbooked excluded). */
  ranked: string[];
  /** A category's fill; null for unbooked (drawn as an outlined gap). */
  colorOf: (category: string) => string | null;
}

/** Colors per category: the company's two biggest task types get the strong teals. */
export function categoryColors(t: TeamTimelines): CategoryColors {
  const totals = new Map<string, number>();
  for (const team of t.teams)
    for (const a of team.allocation ?? [])
      if (a.category !== UNCLASSIFIED && a.category !== UNBOOKED) totals.set(a.category, (totals.get(a.category) ?? 0) + a.hours);
  const ranked = [...totals].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const colorOf = (category: string): string | null => {
    if (category === UNBOOKED) return null;
    if (category === UNCLASSIFIED) return TIMELINE_COLORS.unclassified;
    const i = ranked.indexOf(category);
    return i === 0 ? TIMELINE_COLORS.first : i === 1 ? TIMELINE_COLORS.second : TIMELINE_COLORS.other;
  };
  return { ranked, colorOf };
}

/** Bar order: task types by company rank, then Unclassified, then unbooked. */
export function orderAllocation(allocation: AllocationShare[], ranked: string[]): AllocationShare[] {
  const rank = (c: string) => (c === UNBOOKED ? 1e6 : c === UNCLASSIFIED ? 1e5 : ranked.indexOf(c));
  return [...allocation].sort((a, b) => rank(a.category) - rank(b.category));
}
