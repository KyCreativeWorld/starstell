/**
 * Turns an engine result into the app's Report, so Dashboard, Bottlenecks and
 * Solutions show computed numbers the same way they show an imported PDF.
 * Each workflow becomes one bottleneck, in the engine's priority order, with
 * its three options (process fix, copilot, automation).
 *
 * People appear only as team totals: the engine never reports individuals.
 */
import type { Bottleneck, LabeledValue, Report, SolutionOption, Team } from '../report/types';
import type { Action, Alternative, EconomicDecision, EngineResult, EvidenceMap, Route } from './types';

const money = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) ? `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}` : undefined;

const teamId = (name: string) => `team-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

export const ROUTE_LABEL: Record<Route, string> = {
  AUTOMATE_H1_H2: 'Automation candidate',
  AUGMENT_COPILOT_H3_H4: 'Copilot with human review',
  HUMAN_ONLY_H5: 'Keep human-led',
  PROCESS_REDESIGN_FIRST: 'Redesign the process first',
  INSUFFICIENT_DATA: 'Not enough data',
};

export const DECISION_LABEL: Record<EconomicDecision, string> = {
  RECOMMENDED_AI_PILOT: 'Run an AI pilot',
  RECOMMENDED_PROCESS_FIX: 'Fix the process',
  FIX_HANDOFF_BEFORE_AI: 'Fix the handoff before any AI',
  VETOED_REDESIGN_FIRST: 'Vetoed for AI: redesign first',
  DEFER_LOW_ROI: 'Defer: not worth buying at this volume',
  INSUFFICIENT_DATA: 'Collect more data',
};

/** Worded so the app's High / Med / Low feasibility filter can read it. */
const FEASIBILITY: Record<Route, string | undefined> = {
  AUTOMATE_H1_H2: 'High (automation green light)',
  AUGMENT_COPILOT_H3_H4: 'Medium (copilot with human review)',
  HUMAN_ONLY_H5: 'Low (keep human-led)',
  PROCESS_REDESIGN_FIRST: 'Low (redesign the process first)',
  INSUFFICIENT_DATA: undefined,
};

const KIND_LABEL: Record<Alternative['kind'], string> = {
  process: 'Process fix',
  copilot: 'AI copilot',
  automation: 'Automation',
};

function option(alt: Alternative, index: number, action: Action, evidence: EvidenceMap): SolutionOption {
  const roi = alt.roi;
  // The option's ROI simulation record, when there is one.
  const roiEvidence = alt.finance_evidence;
  const recommended = action.recommended_p50_usd !== null && alt.kind === action.recommended_kind && alt.option === action.recommended_option;
  const rows: LabeledValue[] = [{ label: 'Status', value: alt.status }];
  if (roi) {
    rows.push(
      { label: '3-year NPV (P10 / P50 / P90)', value: `${money(roi.p10_usd)} / ${money(roi.p50_usd)} / ${money(roi.p90_usd)}` },
      { label: 'Chance of positive NPV', value: `${roi.prob_positive_pct}%` },
    );
    if (roiEvidence && evidence[roiEvidence]) rows.push({ label: 'Evidence', value: roiEvidence });
  }
  const governance = [alt.status, roi ? `${roi.prob_positive_pct}% chance of positive 3-year NPV (P50 ${money(roi.p50_usd)})` : undefined]
    .filter(Boolean)
    .join(' · ');
  const risks = [
    alt.exclusions.length ? `Catalog options ruled out: ${alt.exclusions.join('; ')}.` : undefined,
    alt.status === 'Blocked by workflow gate' ? `Not allowed for this workflow: ${ROUTE_LABEL[action.route].toLowerCase()}.` : undefined,
    alt.entry_level_training || undefined,
  ]
    .filter(Boolean)
    .join(' ');
  return {
    letter: 'ABC'[index] ?? String(index + 1),
    name: alt.option,
    type: KIND_LABEL[alt.kind],
    howItSolves: alt.description || undefined,
    vendors: alt.vendor && alt.vendor !== '—' ? alt.vendor : undefined,
    upfrontCost: roi ? money(roi.upfront_usd) : undefined,
    ongoingCost: roi ? `${money(roi.annual_usd)}/yr` : undefined,
    implementationTime: alt.weeks ? `${alt.weeks} weeks` : undefined,
    hoursSaved: roi?.median_year3_recaptured_hours ? `${Math.round(roi.median_year3_recaptured_hours).toLocaleString('en-US')} h/yr` : undefined,
    annualSavings: roi ? `${money(roi.median_annual_savings_usd)}/yr` : undefined,
    payback: roi ? (roi.conditional_median_payback_months !== null ? `${roi.conditional_median_payback_months} months` : 'Over 3 years') : undefined,
    governanceRisk: governance || undefined,
    risks: risks || undefined,
    rows,
    recommended,
    alsoSuggested: false,
  };
}

function describeToday(result: EngineResult, action: Action): string {
  const w = result.workflows[action.workflow];
  const m = w.metrics;
  const parts = [
    m.median_elapsed_hours !== null ? `A typical case takes ${m.median_elapsed_hours} h from start to finish (${m.completed_cases} completed cases observed).` : undefined,
    m.median_wait_proxy_hours !== null ? `About ${m.median_wait_proxy_hours} h of that is waiting rather than active work.` : undefined,
    m.rework_pct ? `${m.rework_pct}% of cases repeat a step.` : undefined,
    m.input_ready_pct !== null ? `Inputs arrive complete in ${m.input_ready_pct}% of cases.` : undefined,
    m.missing_artifacts ? `${m.missing_artifacts} of ${m.mature_artifact_cases} cases were missing the required record within its deadline.` : undefined,
    m.top_handoff ? `Most cross-team handoffs go ${m.top_handoff} (${m.top_handoff_share_pct}%).` : undefined,
  ];
  return parts.filter(Boolean).join(' ');
}

export function engineResultToReport(result: EngineResult, fileName: string): Report {
  const teams = new Map<string, Team>();
  for (const t of result.scope.teams) {
    teams.set(t.name.toLowerCase(), { id: teamId(t.name), name: t.name, headcount: t.headcount, hoursLost: 0, bottleneckIds: [] });
  }
  const ensureTeam = (name: string): Team => {
    const key = name.toLowerCase();
    let t = teams.get(key);
    if (!t) teams.set(key, (t = { id: teamId(name), name, hoursLost: 0, bottleneckIds: [] }));
    return t;
  };

  const bottlenecks: Bottleneck[] = result.actions.map((a, i) => {
    const w = result.workflows[a.workflow];
    const m = w.metrics;
    const id = `bn-${i + 1}`;
    const owners = a.owner.split('+').map((s) => s.trim()).filter(Boolean);
    const ownerTeams = owners.map(ensureTeam);
    for (const t of ownerTeams) {
      t.bottleneckIds.push(id);
      t.hoursLost = Math.round(((t.hoursLost ?? 0) + m.weekly_baseline_hours / ownerTeams.length) * 10) / 10;
    }
    const impact: LabeledValue[] = [
      { label: 'Decision', value: DECISION_LABEL[a.economic_decision] },
      { label: 'AI readiness score', value: a.score !== null ? `${a.score} / 10 (${ROUTE_LABEL[a.route].toLowerCase()})` : ROUTE_LABEL[a.route] },
      { label: 'Desire vs. capability', value: a.workbank_zone },
      { label: 'Median case time', value: m.median_elapsed_hours !== null ? `${m.median_elapsed_hours} h` : '—' },
      { label: 'Wait vs. active time (p90)', value: m.p90_wait_to_active_ratio !== null ? `${m.p90_wait_to_active_ratio}×` : '—' },
      { label: 'Rework', value: m.rework_pct !== null ? `${m.rework_pct}% of cases` : '—' },
      { label: 'Inputs ready', value: m.input_ready_pct !== null ? `${m.input_ready_pct}% of cases` : '—' },
      { label: 'Yearly volume', value: `${m.annual_baseline_hours.toLocaleString('en-US')} h of work` },
    ];
    const evidenceIds = [...new Set([w.evidence, a.evidence].filter((x): x is string => !!x && !!result.evidence[x]))];
    if (evidenceIds.length) impact.push({ label: 'Evidence', value: evidenceIds.join(', ') });
    if (w.cohort_comparison?.statistically_significant) {
      const c = w.cohort_comparison;
      impact.push({
        label: 'Significant difference',
        value: `${c.group_a_label} ${c.group_a_median_h} h vs. ${c.group_b_label.toLowerCase()} ${c.group_b_median_h} h (p = ${c.p_value})`,
      });
    }
    const roadmap = a.roadmap_90d;
    return {
      id,
      rank: i + 1,
      name: a.workflow,
      teamIds: ownerTeams.map((t) => t.id),
      departmentsText: a.owner,
      totalHours: m.weekly_baseline_hours,
      annualCost: m.annual_labor_cost_usd,
      feasibility: FEASIBILITY[a.route],
      summary: w.findings[0] ?? `${DECISION_LABEL[a.economic_decision]}.`,
      whatHappensToday: describeToday(result, a) || undefined,
      impact,
      rootCauses: [...w.findings, ...a.veto_reasons],
      options: a.alternatives.map((alt, idx) => option(alt, idx, a, result.evidence)),
      recommendation: [
        a.next_step,
        roadmap.days_1_30 !== a.next_step ? `Days 1–30: ${roadmap.days_1_30}` : undefined,
        `Days 31–60: ${roadmap.days_31_60}`,
        `Days 61–90: ${roadmap.days_61_90}`,
      ]
        .filter(Boolean)
        .join(' '),
    };
  });

  const totalCost = bottlenecks.reduce((s, b) => s + (b.annualCost ?? 0), 0);
  const totalHours = bottlenecks.reduce((s, b) => s + (b.totalHours ?? 0), 0);
  const count = (d: EconomicDecision) => result.actions.filter((a) => a.economic_decision === d).length;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const asks = [
    count('RECOMMENDED_AI_PILOT') ? `approve ${plural(count('RECOMMENDED_AI_PILOT'), 'AI pilot', 'AI pilots')}` : undefined,
    count('RECOMMENDED_PROCESS_FIX') ? `fund ${plural(count('RECOMMENDED_PROCESS_FIX'), 'process fix', 'process fixes')}` : undefined,
    count('FIX_HANDOFF_BEFORE_AI') ? `fix ${plural(count('FIX_HANDOFF_BEFORE_AI'), 'hand-off between teams', 'hand-offs between teams')} before any AI spend` : undefined,
    count('VETOED_REDESIGN_FIRST') ? `redesign ${plural(count('VETOED_REDESIGN_FIRST'), 'process', 'processes')} that are not ready for AI` : undefined,
  ].filter(Boolean);
  const flagged = result.actions.filter((a) => result.workflows[a.workflow].findings.length).length;
  const s = result.scope;

  const reclaimable = result.licenses.reduce((n, l) => n + (l.annual_reclaimable_usd ?? 0), 0);
  const skipped = result.steps.filter((st) => st.status === 'skipped').map((st) => st.title.toLowerCase());
  const notes = [
    'Computed on this device by the Starstell engine from the folder\'s normalized data. Costs and hours are the labor baseline from policy.json; ROI figures are simulated (10,000 trials per option).',
    result.network.spof
      ? `One person handles ${result.network.spof.cross_dept_share_pct}% of cross-team handoffs (${result.network.spof.total_cross_dept_handoffs} total), a single point of failure. Shown as a role, not by name.`
      : undefined,
    result.network.communication_leaks
      ? `${result.network.communication_leaks.dropped_threads} of ${result.network.communication_leaks.total_email_events} email events (${result.network.communication_leaks.drop_rate_pct}%) were threads dropped with no action.`
      : undefined,
    reclaimable > 0 ? `${money(reclaimable)}/yr could be reclaimed from unused software seats.` : undefined,
    ...result.licenses
      .filter((l) => l.status === 'Insufficient usage coverage')
      .map((l) => `${l.tool}: seat use not judged, because usage logging is incomplete.`),
    Object.keys(s.unmapped_workflows).length
      ? `Events for workflows not in policy.json were ignored: ${Object.entries(s.unmapped_workflows).map(([k, n]) => `${k} (${n})`).join(', ')}.`
      : undefined,
    s.unresolved_actors ? `${s.unresolved_actors} events had a person who couldn't be matched to an employee.` : undefined,
    s.borderline_identity_reviews.length ? `${s.borderline_identity_reviews.length} possible identity matches need a person to confirm them.` : undefined,
    skipped.length ? `Not computed yet: ${skipped.join(', ')}.` : undefined,
  ].filter((n): n is string => !!n);

  return {
    version: 1,
    fileName,
    importedAt: result.created_at,
    client: s.company,
    title: 'Workforce & AI Readiness Assessment',
    reportDate: result.created_at.slice(0, 10),
    preparedBy: 'Starstell engine (on-device)',
    engagementPeriod: `${s.observation_start.slice(0, 10)} to ${s.observation_end.slice(0, 10)} · ${s.observed_workdays} workdays observed`,
    executiveSummary:
      `Starstell reviewed ${s.valid_events.toLocaleString('en-US')} work records from ${plural(s.employees, 'employee', 'employees')}. ` +
      `${flagged} of ${plural(result.actions.length, 'work process is', 'work processes are')} slower or more repetitive than they need to be. ` +
      `Together they cost about ${money(totalCost)} a year in staff time (${Math.round(totalHours)} hours a week).`,
    decisionRequested: asks.length ? `${asks.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()) : undefined,
    assumptions: [
      { label: 'Wage burden (benefits and overhead on pay)', value: `${s.wage_burden}×` },
      { label: 'Discount rate', value: `${Math.round(s.discount_rate * 1000) / 10}%` },
      ...(s.budget_upfront_usd !== null ? [{ label: 'Upfront budget', value: money(s.budget_upfront_usd)! }] : []),
      ...(s.budget_annual_usd !== null ? [{ label: 'Annual budget', value: `${money(s.budget_annual_usd)}/yr` }] : []),
      { label: 'Adoption by year', value: '45% / 85% / 100%' },
      { label: 'Simulation trials', value: result.config.simulations.toLocaleString('en-US') },
      { label: 'Minimum cases to judge a workflow', value: String(result.config.minCases) },
      { label: 'Smallest group reported', value: `${result.config.minCohort} people` },
    ],
    teams: [...teams.values()],
    bottlenecks,
    totals: { annualCost: Math.round(totalCost), hoursPerWeek: Math.round(totalHours * 10) / 10, employees: s.employees },
    notes,
    engine: compactResult(result),
  };
}

/** The result saved with the report: evidence keeps its counts but not every event ID, to stay small. */
function compactResult(result: EngineResult): EngineResult {
  const evidence: EngineResult['evidence'] = {};
  for (const [id, e] of Object.entries(result.evidence)) {
    evidence[id] = { ...e, metrics: { ...e.metrics, event_count: e.event_ids.length }, event_ids: e.event_ids.slice(0, 20) };
  }
  return { ...result, evidence };
}
