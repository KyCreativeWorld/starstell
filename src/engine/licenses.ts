/**
 * 30-day SaaS shelfware audit.
 * A paid seat with no recorded use in the last 30 days is dormant. Tools with
 * fewer than `minCohort` seats are left out, and a tool is only judged when its
 * usage logging is complete; otherwise it says so instead of guessing.
 */
import { localDay, parseBool, parseTimestamp, validateNumber } from './ingest';
import { coverage, registerEvidence } from './process';
import { roundTo } from './stats';
import { type EngineEvent, EngineInputError, type EvidenceMap, type LicenseResult, type LicenseRow, type Policy, type StaffMember } from './types';

const DAY = 86_400_000;

export function licenseAnalysis(
  policy: Policy,
  staff: Record<string, StaffMember>,
  events: EngineEvent[],
  licenses: LicenseRow[],
  evidence: EvidenceMap,
  minCohort = 5,
): LicenseResult[] {
  const end = parseTimestamp(policy.observation_end);
  const cutoff = end - 30 * DAY;
  const fullWindow = parseTimestamp(policy.observation_start) <= cutoff;
  const cutoffDate = localDay(cutoff, policy.timezone).date;

  const seats = new Map<string, Map<string, { monthly: number; reclaimable: boolean; since: string | null }>>();
  for (const row of licenses) {
    const tool = (row.tool ?? '').trim();
    const emp = (row.employee_id ?? '').trim();
    const roster = seats.get(tool) ?? seats.set(tool, new Map()).get(tool)!;
    if (!tool || !staff[emp] || roster.has(emp)) {
      throw new EngineInputError('License rows require a known employee, tool and one row per seat.');
    }
    const since = (row.paid_since ?? '').trim();
    if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new EngineInputError(`paid_since must be a date like 2026-08-01 (got ${since}).`);
    roster.set(emp, {
      monthly: validateNumber(row.monthly_usd, 'monthly_usd'),
      reclaimable: row.reclaimable !== undefined && row.reclaimable !== '' && parseBool(row.reclaimable),
      since: since || null,
    });
  }

  const activity = new Map<string, Set<string>>();
  const refs = new Map<string, string[]>();
  for (const e of events) {
    if (e.source === 'usage' && e.activity === 'tool_used' && e.at >= cutoff) {
      if (e.employee) (activity.get(e.tool) ?? activity.set(e.tool, new Set()).get(e.tool)!).add(e.employee);
      (refs.get(e.tool) ?? refs.set(e.tool, []).get(e.tool)!).push(e.id);
    }
  }

  const out: LicenseResult[] = [];
  for (const tool of [...seats.keys()].sort()) {
    const roster = seats.get(tool)!;
    if (roster.size < minCohort) continue;
    const observable =
      fullWindow &&
      coverage(policy.source_coverage, 'usage') === 'complete' &&
      coverage(policy.usage_coverage, tool) === 'complete' &&
      !events.some((e) => e.source === 'usage' && e.tool === tool && e.at >= cutoff && !e.employee);
    const eligible = [...roster.entries()].filter(([, s]) => s.since && s.since <= cutoffDate);
    const used = activity.get(tool) ?? new Set<string>();
    const dormant = observable ? eligible.filter(([emp]) => !used.has(emp)) : [];
    const row: Omit<LicenseResult, 'evidence'> = {
      tool,
      paid_seats: roster.size,
      observed_30d_seats: observable ? eligible.length : null,
      active_seats: observable ? eligible.length - dormant.length : null,
      dormant_seats: observable ? dormant.length : null,
      utilization_pct: observable ? roundTo((100 * (eligible.length - dormant.length)) / Math.max(eligible.length, 1), 1) : null,
      annual_reclaimable_usd: observable
        ? roundTo(12 * dormant.filter(([, s]) => s.reclaimable).reduce((sum, [, s]) => sum + s.monthly, 0), 2)
        : null,
      status: observable ? 'Review at renewal' : 'Insufficient usage coverage',
    };
    out.push({ ...row, evidence: registerEvidence(evidence, `license:${tool}`, `${tool} 30-day license audit`, { ...row }, refs.get(tool) ?? []) });
  }
  return out;
}
