/**
 * Types for the Starstell engine: deterministic consulting math that runs on
 * the device, with no server and no AI model.
 *
 * Input is a "normalized company" folder:
 *   policy.json      company settings and one entry per workflow (required)
 *   employees.csv    employee_id, team[, timezone, display_name, role] (required)
 *   events.jsonl     one event per line, or events.csv (exactly one is required)
 *   identities.csv   source, actor, employee_id (optional alias map)
 *   licenses.csv     employee_id, tool, monthly_usd, reclaimable, paid_since (optional)
 *   catalog.json     solution options to compare (optional)
 */

export type Coverage = 'complete' | 'partial' | 'unknown' | 'disconnected';

export const STAGES = ['Reach', 'Acquire', 'Convert', 'Expand', 'Enabling Ops'] as const;

export interface RequiredArtifact {
  activity: string;
  source: string;
  sla_hours: number;
}

export interface WorkflowPolicy {
  stage: string;
  owner: string;
  /** Activity that opens a case. */
  start: string;
  /** Activity that closes a case. */
  end: string;
  kpi?: string;
  required_artifact?: RequiredArtifact | null;
  /** MCDA inputs scored 0–10 by a human. */
  error_tolerance: number | null;
  accuracy: number | null;
  decoupling: number | null;
  low_judgment: number | null;
  /** WORKBank stakeholder desire, 0–5. */
  stakeholder_desire: number | null;
  annual_cases: number | null;
  minutes_per_case: number | null;
  base_hourly_usd: number | null;
  integrations?: string[];
  entry_level?: boolean;
}

export interface Policy {
  company: string;
  timezone: string;
  observation_start: string;
  observation_end: string;
  wage_burden?: number;
  discount_rate?: number;
  budget_annual_usd?: number;
  budget_upfront_usd?: number;
  required_controls?: string[];
  source_coverage?: Record<string, Coverage>;
  usage_coverage?: Record<string, Coverage>;
  workflows: Record<string, WorkflowPolicy>;
  synthetic?: boolean;
}

export interface StaffMember {
  team: string;
  timezone: string;
  display_name: string;
  role: string;
}

export interface RelatedObject {
  id: string;
  type: string;
  qualifier: string;
}

/** One validated event. Times are epoch milliseconds (UTC). */
export interface EngineEvent {
  id: string;
  source: string;
  sourceKey: string;
  at: number;
  employee: string | null;
  team: string | null;
  case: string;
  workflow: string;
  activity: string;
  text: string;
  objects: RelatedObject[];
  active: number | null;
  ready: boolean | null;
  booked: number | null;
  duration: number | null;
  participants: number | null;
  tool: string;
  skill: string;
  outcome: '' | 'verified' | 'failed';
}

export interface LicenseRow {
  employee_id: string;
  tool: string;
  monthly_usd: string;
  reclaimable?: string;
  paid_since?: string;
}

export type OptionKind = 'process' | 'copilot' | 'automation';

export interface CatalogOption {
  id: string;
  workflow: string;
  kind: OptionKind | string;
  vendor?: string;
  title?: string;
  description?: string;
  integrations?: string[];
  controls?: string[];
  compliance?: string[];
  implementation_usd: number;
  training_usd: number;
  annual_usd: number;
  weeks: number;
  /** Triangular [low, mode, high] share of case time saved, 0–1. */
  efficiency: number[];
  /** Triangular [low, mode, high] share of case time spent reviewing output, 0–1. */
  qa: number[];
  skills?: string[];
  esco_deltas?: string[];
  verified?: boolean;
  pricing_basis?: string;
}

export interface Evidence {
  id: string;
  title: string;
  metrics: Record<string, unknown>;
  event_ids: string[];
}

export type EvidenceMap = Record<string, Evidence>;

export interface IdentityReview {
  source: string;
  raw_actor: string;
  candidate_employee_id: string;
  match_probability: number;
  status: 'pending_admin_review';
}

export interface LoadedCompany {
  policy: Policy;
  staff: Record<string, StaffMember>;
  events: EngineEvent[];
  licenses: LicenseRow[];
  catalog: CatalogOption[];
  diagnostics: {
    events: number;
    employees: number;
    duplicates: number;
    outside_window: number;
    unresolved_actors: number;
    linkage_methods: Record<string, number>;
    borderline_identity_reviews: IdentityReview[];
  };
}

export interface CohortComparison {
  comparison: string;
  group_a_label: string;
  group_a_n: number;
  group_a_median_h: number | null;
  group_b_label: string;
  group_b_n: number;
  group_b_median_h: number | null;
  mann_whitney_u: number;
  p_value: number;
  statistically_significant: boolean;
}

export interface WorkflowMetrics {
  completed_cases: number;
  open_cases: number;
  excluded_ambiguous_starts: number;
  median_elapsed_hours: number | null;
  wait_proxy_cases: number;
  median_wait_proxy_hours: number | null;
  p90_wait_to_active_ratio: number | null;
  rework_pct: number | null;
  most_common_trace_pct: number | null;
  input_ready_pct: number | null;
  readiness_observed_cases: number;
  mature_artifact_cases: number;
  missing_artifacts: number | null;
  pending_artifact_sla: number | null;
  median_hours_missing: number | null;
  median_hours_present: number | null;
  missing_completed_cohort: number;
  present_completed_cohort: number;
  cross_team_handoffs: number;
  top_handoff: string | null;
  top_handoff_share_pct: number | null;
  median_cross_team_handoff_elapsed_hours: number | null;
  annual_baseline_hours: number;
  weekly_baseline_hours: number;
  annual_labor_cost_usd: number;
}

export interface WorkflowResult {
  stage: string;
  owner: string;
  kpi: string;
  evidence: string;
  eligible: boolean;
  findings: string[];
  metrics: WorkflowMetrics;
  cohort_comparison: CohortComparison | null;
  variants: { trace: string; cases: number }[];
  transitions: { from: string; to: string; count: number; median_hours: number | null }[];
}

export interface NetworkDiagnostics {
  actor_nodes: number;
  actor_edges: number;
  team_handoff_edges: { from: string; to: string; count: number }[];
  /** A single person who mediates most cross-team handoffs. Shown as a role, never by name. */
  spof: {
    detected: true;
    role_cohort: string;
    cross_dept_share_pct: number;
    betweenness_centrality: number;
    total_cross_dept_handoffs: number;
    evidence: string;
  } | null;
  communication_leaks: {
    dropped_threads: number;
    total_email_events: number;
    drop_rate_pct: number;
    evidence: string;
  } | null;
}

export interface LicenseResult {
  tool: string;
  paid_seats: number;
  observed_30d_seats: number | null;
  active_seats: number | null;
  dormant_seats: number | null;
  utilization_pct: number | null;
  annual_reclaimable_usd: number | null;
  status: 'Review at renewal' | 'Insufficient usage coverage';
  evidence: string;
}

export type Route =
  | 'INSUFFICIENT_DATA'
  | 'PROCESS_REDESIGN_FIRST'
  | 'AUGMENT_COPILOT_H3_H4'
  | 'HUMAN_ONLY_H5'
  | 'AUTOMATE_H1_H2';

export type EconomicDecision =
  | 'INSUFFICIENT_DATA'
  | 'FIX_HANDOFF_BEFORE_AI'
  | 'VETOED_REDESIGN_FIRST'
  | 'RECOMMENDED_AI_PILOT'
  | 'RECOMMENDED_PROCESS_FIX'
  | 'DEFER_LOW_ROI';

export interface McdaDimensions {
  readiness: number | null;
  repeatability: number | null;
  error_tolerance: number | null;
  accuracy: number | null;
  decoupling: number | null;
  low_judgment: number | null;
}

export interface RoiResult {
  p10_usd: number;
  p50_usd: number;
  p90_usd: number;
  roi_p10_pct: number;
  roi_p50_pct: number;
  roi_p90_pct: number;
  prob_positive_pct: number;
  passes_80pct_gate: boolean;
  payback_pct: number;
  conditional_median_payback_months: number | null;
  median_year3_recaptured_hours: number | null;
  median_annual_savings_usd: number;
  annual_baseline_cases: number;
  baseline_minutes_per_case: number;
  base_hourly_usd: number;
  upfront_usd: number;
  annual_usd: number;
  trials: number;
  adoption_by_year: number[];
  discount_rate: number;
  wage_burden: number;
  recapture_range: number[];
  efficiency_range: number[];
  review_overhead_range: number[];
}

export interface Alternative {
  kind: OptionKind;
  vendor: string;
  option: string;
  description: string;
  status: 'Blocked by workflow gate' | 'Modeled option' | 'Insufficient ROI inputs' | 'Catalog match unavailable';
  id: string | null;
  weeks: number | null;
  pricing_basis: string | null;
  rrf_match_score: number | null;
  compliance: string[];
  skills: string[];
  esco_deltas: string[];
  entry_level_training: string;
  roi: RoiResult | null;
  exclusions: string[];
  finance_evidence: string | null;
}

export interface Action {
  workflow: string;
  stage: string;
  owner: string;
  kpi: string;
  route: Route;
  economic_decision: EconomicDecision;
  score: number | null;
  dimensions: McdaDimensions;
  veto_reasons: string[];
  workbank_zone: string;
  evidence: string;
  next_step: string;
  recommended_option: string;
  recommended_vendor: string;
  recommended_kind: OptionKind;
  recommended_p50_usd: number | null;
  roadmap_90d: { days_1_30: string; days_31_60: string; days_61_90: string };
  alternatives: Alternative[];
  hitl_status: 'pending';
}

export interface EngineConfig {
  /** Fewest completed cases before a workflow is judged. */
  minCases: number;
  /** Fewest observed workdays before a workflow is judged. */
  minWorkdays: number;
  /** Smallest group reported (k-anonymity). */
  minCohort: number;
  /** Monte Carlo trials per option. */
  simulations: number;
  seed: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  minCases: 5,
  minWorkdays: 14,
  minCohort: 5,
  simulations: 10_000,
  seed: 42,
};

export interface EngineStep {
  phase: number;
  step: number;
  title: string;
  status: 'done' | 'skipped';
  detail: string;
}

/** Everything the engine produces. Saved with the report and offered as a download. */
export interface EngineResult {
  engine_version: 1;
  audit_name: string;
  created_at: string;
  config: EngineConfig;
  scope: {
    company: string;
    synthetic: boolean;
    timezone: string;
    observation_start: string;
    observation_end: string;
    observed_workdays: number;
    valid_events: number;
    employees: number;
    teams: { name: string; headcount: number }[];
    wage_burden: number;
    discount_rate: number;
    budget_annual_usd: number | null;
    budget_upfront_usd: number | null;
    source_coverage: Record<string, Coverage>;
    unmapped_workflows: Record<string, number>;
    duplicates: number;
    outside_window: number;
    unresolved_actors: number;
    linkage_methods: Record<string, number>;
    borderline_identity_reviews: IdentityReview[];
  };
  workflows: Record<string, WorkflowResult>;
  network: NetworkDiagnostics;
  licenses: LicenseResult[];
  actions: Action[];
  evidence: EvidenceMap;
  steps: EngineStep[];
}

export class EngineInputError extends Error {}
