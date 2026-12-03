/**
 * Runs the Starstell engine on a normalized company export, on the device,
 * in the same 10 steps and 5 phases as the audit pipeline. Steps that need an
 * AI model or aren't built yet are reported as skipped, with the reason.
 */
import { loadCompany, type CompanyFiles } from './ingest';
import { licenseAnalysis } from './licenses';
import { observedWorkdays, processAnalysis } from './process';
import { evaluateSolutions } from './solutions';
import { DEFAULT_ENGINE_CONFIG, type EngineConfig, type EngineResult, type EngineStep, type EvidenceMap } from './types';

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

const NOT_PORTED = 'Not in the on-device engine yet.';

export async function runEngine(
  files: CompanyFiles,
  auditName: string,
  onProgress?: (message: string) => void,
  config: EngineConfig = DEFAULT_ENGINE_CONFIG,
): Promise<EngineResult> {
  const steps: EngineStep[] = [];
  const step = (phase: number, n: number, title: string, status: EngineStep['status'], detail: string) =>
    steps.push({ phase, step: n, title, status, detail });
  const evidence: EvidenceMap = {};

  onProgress?.('Checking the company data…');
  await yieldToUi();
  const company = loadCompany(files);
  const { policy, staff, events, diagnostics } = company;
  step(1, 1, 'Check data and link identities', 'done', `${diagnostics.events} events, ${diagnostics.employees} employees, ${diagnostics.duplicates} duplicates removed`);
  step(1, 2, 'Sessionize work and build the event graph', 'skipped', NOT_PORTED);
  step(1, 3, 'Skill calibration', 'skipped', NOT_PORTED);

  onProgress?.('Measuring each workflow…');
  await yieldToUi();
  const process = processAnalysis(policy, events, evidence, config.minCases, config.minWorkdays);
  const flagged = Object.values(process.workflows).filter((w) => w.findings.length).length;
  step(2, 4, 'Process mining, handoffs and single points of failure', 'done', `${Object.keys(process.workflows).length} workflows measured, ${flagged} with findings`);
  step(2, 5, 'Collaboration and context-switching', 'skipped', NOT_PORTED);

  onProgress?.('Checking software licenses…');
  await yieldToUi();
  const licenses = licenseAnalysis(policy, staff, events, company.licenses, evidence, config.minCohort);
  if (company.licenses.length) step(2, 6, '30-day license shelfware audit', 'done', `${licenses.length} tools with ${config.minCohort}+ seats checked`);
  else step(2, 6, '30-day license shelfware audit', 'skipped', 'No licenses.csv in the folder.');

  onProgress?.(`Scoring workflows and simulating ROI (${config.simulations.toLocaleString()} trials per option)…`);
  await yieldToUi();
  const actions = evaluateSolutions(policy, process.workflows, company.catalog, evidence, {
    simulations: config.simulations,
    seed: config.seed,
    minCases: config.minCases,
  });
  step(3, 7, '6-factor scoring, veto gates and Monte Carlo ROI', 'done', `${actions.length} workflows routed`);
  step(4, 8, 'Vendor matching and option comparison', 'done', `${actions.reduce((n, a) => n + a.alternatives.filter((x) => x.roi).length, 0)} options modeled`);
  step(5, 9, 'Two-stage citation review', 'skipped', 'Needs an AI model; not in the on-device engine yet.');
  step(5, 10, 'Build the report', 'done', 'Loaded into Dashboard, Bottlenecks and Solutions');

  const teamSizes = new Map<string, number>();
  Object.values(staff).forEach((s) => teamSizes.set(s.team, (teamSizes.get(s.team) ?? 0) + 1));

  return {
    engine_version: 1,
    audit_name: auditName,
    created_at: new Date().toISOString(),
    config,
    scope: {
      company: policy.company,
      synthetic: !!policy.synthetic,
      timezone: policy.timezone,
      observation_start: policy.observation_start,
      observation_end: policy.observation_end,
      observed_workdays: observedWorkdays(events, policy),
      valid_events: events.length,
      employees: Object.keys(staff).length,
      teams: [...teamSizes.entries()].map(([name, headcount]) => ({ name, headcount })),
      wage_burden: policy.wage_burden ?? 1.35,
      discount_rate: policy.discount_rate ?? 0.1,
      budget_annual_usd: policy.budget_annual_usd ?? null,
      budget_upfront_usd: policy.budget_upfront_usd ?? null,
      source_coverage: policy.source_coverage ?? {},
      unmapped_workflows: process.unknown,
      duplicates: diagnostics.duplicates,
      outside_window: diagnostics.outside_window,
      unresolved_actors: diagnostics.unresolved_actors,
      linkage_methods: diagnostics.linkage_methods,
      borderline_identity_reviews: diagnostics.borderline_identity_reviews,
    },
    workflows: process.workflows,
    network: process.network,
    licenses,
    actions,
    evidence,
    steps,
  };
}
