/**
 * Step 5's statistics, computed in code (Phase 2 brief, Section 5): each team
 * against the rest of the company, per measure, from one value per person.
 *
 * - Minimum group size: a team with fewer than 5 people with a value is suppressed (min_group).
 * - Dominance: one person holding more than half a team's non-negative total suppresses that cell.
 * - Recording discipline: a team whose time-entry coverage is under 70% is reported
 *   descriptively but kept out of the tests and out of every baseline.
 * - Test: two-sided Mann–Whitney U (normal approximation, tie and continuity corrected),
 *   Cliff's delta as the effect size, Benjamini–Hochberg across every test run.
 * - Verdict: notable only with adjusted p < 0.05 and |delta| >= 0.33.
 *
 * The AI then checks confounders, handles complementary suppression and writes the
 * hypotheses and summary; it does not redo this arithmetic.
 */

type Json = Record<string, unknown>;

export const MIN_GROUP = 5;
export const MIN_COVERAGE = 0.7;
export const ALPHA = 0.05;
export const MEDIUM_EFFECT = 0.33;

export interface PersonValue {
  team_id: string;
  measure_id: string;
  person_id: string;
  value: number;
  unit: string;
}

export interface TeamCoverage {
  /** Share of person-workdays with any logged hours. */
  coverage: number | null;
  /** People with any activity in the window. */
  people: number;
}

export interface Comparison {
  finding_id: string;
  team_id: string;
  measure_id: string;
  unit: string;
  team_value: { median: number; q1: number; q3: number; p90: number; mean: number } | null;
  baseline_value: { median: number; q1: number; q3: number; p90: number; definition: string } | null;
  difference: number | null;
  n_people: number;
  n_baseline: number;
  coverage: number | null;
  test_used: string;
  u_statistic: number | null;
  p_value: number | null;
  adjusted_p: number | null;
  effect_size: { cliffs_delta: number } | null;
  verdict: 'notable_higher' | 'notable_lower' | 'no_clear_difference' | 'descriptive_only' | 'suppressed' | 'insufficient_data';
  reason?: string;
  confounders_checked: string[];
  evidence_type: 'DIRECT_EVIDENCE' | 'INSUFFICIENT_DATA';
  evidence_refs: string[];
}

export interface Suppression {
  team_id: string;
  measure_id: string;
  rule: 'min_group' | 'dominance';
}

/** Reads Step 4's working_person_values, keeping only well-formed numeric entries. */
export function readPersonValues(raw: unknown): PersonValue[] {
  if (!Array.isArray(raw)) return [];
  const out: PersonValue[] = [];
  for (const v of raw) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const value = typeof r.value === 'number' ? r.value : typeof r.value === 'string' ? Number(r.value) : NaN;
    if (!Number.isFinite(value) || !r.team_id || !r.measure_id || !r.person_id) continue;
    out.push({
      team_id: String(r.team_id),
      measure_id: String(r.measure_id),
      person_id: String(r.person_id),
      value,
      unit: r.unit == null ? '' : String(r.unit),
    });
  }
  return out;
}

const round = (x: number, d = 3) => {
  const f = 10 ** d;
  return Math.round(x * f) / f;
};

/** Linear-interpolated quantile of sorted values. */
function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function describe(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  return {
    median: round(quantile(s, 0.5)),
    q1: round(quantile(s, 0.25)),
    q3: round(quantile(s, 0.75)),
    p90: round(quantile(s, 0.9)),
    mean: round(s.reduce((a, b) => a + b, 0) / s.length),
  };
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf), accurate to about 1e-7. */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * (Math.abs(z) / Math.SQRT2));
  const erf =
    1 -
    t *
      (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Two-sided Mann–Whitney U for a against b, and Cliff's delta (how often a exceeds b, minus the reverse). */
export function mannWhitney(a: number[], b: number[]): { u: number; p: number; delta: number } {
  const n1 = a.length;
  const n2 = b.length;
  const all = [...a.map((v) => ({ v, g: 0 })), ...b.map((v) => ({ v, g: 1 }))].sort((x, y) => x.v - y.v);
  const ranks = new Array<number>(all.length);
  let tie = 0;
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j + 1 < all.length && all[j + 1].v === all[i].v) j++;
    const r = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) ranks[k] = r;
    const t = j - i + 1;
    tie += t ** 3 - t;
    i = j + 1;
  }
  let r1 = 0;
  all.forEach((x, i) => {
    if (x.g === 0) r1 += ranks[i];
  });
  const u1 = r1 - (n1 * (n1 + 1)) / 2;
  const u2 = n1 * n2 - u1;
  // U1 counts pairs where a wins (ties count half), so delta = (U1 - U2) / (n1 n2).
  const delta = (u1 - u2) / (n1 * n2);
  const n = n1 + n2;
  const sigma = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tie / (n * (n - 1))));
  if (!(sigma > 0)) return { u: u1, p: 1, delta };
  const z = (Math.abs(u1 - (n1 * n2) / 2) - 0.5) / sigma;
  return { u: u1, p: Math.min(1, 2 * (1 - normalCdf(Math.max(0, z)))), delta };
}

/** Benjamini–Hochberg adjusted p-values, in the input order. */
export function benjaminiHochberg(ps: number[]): number[] {
  const m = ps.length;
  const order = ps.map((p, i) => ({ p, i })).sort((x, y) => x.p - y.p);
  const adj = new Array<number>(m);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) {
    min = Math.min(min, (order[k].p * m) / (k + 1));
    adj[order[k].i] = min;
  }
  return adj;
}

export function compareTeams(
  values: PersonValue[],
  coverage: Map<string, TeamCoverage>,
): { comparisons: Comparison[]; suppression_log: Suppression[]; parameters: Json } {
  // One value per person per measure: a person with several entries gets their median.
  const byMeasure = new Map<string, Map<string, Map<string, number[]>>>();
  const units = new Map<string, string>();
  for (const v of values) {
    const teams = byMeasure.get(v.measure_id) ?? new Map<string, Map<string, number[]>>();
    byMeasure.set(v.measure_id, teams);
    const people = teams.get(v.team_id) ?? new Map<string, number[]>();
    teams.set(v.team_id, people);
    people.set(v.person_id, [...(people.get(v.person_id) ?? []), v.value]);
    if (v.unit && !units.has(v.measure_id)) units.set(v.measure_id, v.unit);
  }
  const perPerson = (people: Map<string, number[]>) =>
    [...people.values()].map((xs) => quantile([...xs].sort((a, b) => a - b), 0.5));

  const comparisons: Comparison[] = [];
  const suppression_log: Suppression[] = [];
  const tested: Comparison[] = [];
  const lowCoverage = (team: string) => {
    const c = coverage.get(team)?.coverage;
    return c != null && c < MIN_COVERAGE;
  };

  const measures = [...byMeasure.keys()].sort();
  for (const measure of measures) {
    const teams = byMeasure.get(measure)!;
    const teamIds = [...teams.keys()].sort();
    const vals = new Map(teamIds.map((t) => [t, perPerson(teams.get(t)!)]));
    for (const team of teamIds) {
      const mine = vals.get(team)!;
      const cov = coverage.get(team)?.coverage ?? null;
      const row: Comparison = {
        finding_id: '',
        team_id: team,
        measure_id: measure,
        unit: units.get(measure) ?? '',
        team_value: null,
        baseline_value: null,
        difference: null,
        n_people: mine.length,
        n_baseline: 0,
        coverage: cov == null ? null : round(cov),
        test_used: 'mann_whitney_u on person-level values, normal approximation with tie and continuity correction',
        u_statistic: null,
        p_value: null,
        adjusted_p: null,
        effect_size: null,
        verdict: 'insufficient_data',
        confounders_checked: ['team_size', 'coverage'],
        evidence_type: 'DIRECT_EVIDENCE',
        evidence_refs: [`Step 4 person-level values: team ${team}, measure ${measure}, ${mine.length} people`],
      };
      comparisons.push(row);

      if (mine.length < MIN_GROUP) {
        row.verdict = 'suppressed';
        row.reason = `Fewer than ${MIN_GROUP} people have a value.`;
        row.evidence_type = 'INSUFFICIENT_DATA';
        row.evidence_refs = [];
        suppression_log.push({ team_id: team, measure_id: measure, rule: 'min_group' });
        continue;
      }
      const total = mine.reduce((a, b) => a + b, 0);
      if (mine.every((x) => x >= 0) && total > 0 && Math.max(...mine) > total / 2) {
        row.verdict = 'suppressed';
        row.reason = 'dominance';
        row.evidence_type = 'INSUFFICIENT_DATA';
        row.evidence_refs = [];
        suppression_log.push({ team_id: team, measure_id: measure, rule: 'dominance' });
        continue;
      }
      row.team_value = describe(mine);
      if (lowCoverage(team)) {
        row.verdict = 'descriptive_only';
        row.reason = `Time-entry coverage is under ${MIN_COVERAGE * 100}%, so the team is left out of comparisons.`;
        continue;
      }
      // Baseline: everyone in the other teams, except teams with low coverage.
      const baseline = teamIds.filter((t) => t !== team && !lowCoverage(t)).flatMap((t) => vals.get(t)!);
      row.n_baseline = baseline.length;
      if (baseline.length < MIN_GROUP) {
        row.verdict = 'descriptive_only';
        row.reason = `The rest of the company has fewer than ${MIN_GROUP} people with a value for this measure.`;
        continue;
      }
      const b = describe(baseline);
      row.baseline_value = { median: b.median, q1: b.q1, q3: b.q3, p90: b.p90, definition: 'all other teams with coverage of 70% or more' };
      row.difference = round(row.team_value.median - b.median);
      const t = mannWhitney(mine, baseline);
      row.u_statistic = round(t.u, 1);
      row.p_value = round(t.p, 4);
      row.effect_size = { cliffs_delta: round(t.delta) };
      tested.push(row);
    }
  }

  const adjusted = benjaminiHochberg(tested.map((r) => r.p_value ?? 1));
  tested.forEach((r, i) => {
    r.adjusted_p = round(adjusted[i], 4);
    const d = r.effect_size!.cliffs_delta;
    r.verdict =
      r.adjusted_p < ALPHA && Math.abs(d) >= MEDIUM_EFFECT ? (d > 0 ? 'notable_higher' : 'notable_lower') : 'no_clear_difference';
  });
  comparisons.forEach((r, i) => {
    r.finding_id = `P2-S5-${String(i + 1).padStart(3, '0')}`;
  });

  return {
    comparisons,
    suppression_log,
    parameters: {
      computed_in_code: true,
      minimum_group_size: MIN_GROUP,
      minimum_time_entry_coverage: MIN_COVERAGE,
      test: 'two-sided Mann–Whitney U, normal approximation with tie and continuity correction, one value per person (the median if a person has several)',
      effect_size: "Cliff's delta (team vs baseline)",
      multiple_comparisons: `Benjamini–Hochberg across all ${tested.length} tests`,
      notable_if: `adjusted p < ${ALPHA} and |delta| >= ${MEDIUM_EFFECT}`,
      baseline: 'everyone in the other teams, excluding teams with time-entry coverage under 70%',
      dominance_rule: 'a cell is suppressed when one person holds more than half of a non-negative team total',
      measures: measures.length,
      tests_run: tested.length,
    },
  };
}
