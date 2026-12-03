/**
 * Routing, ROI and solution framing.
 *
 * For each workflow:
 *   1. Score it on six dimensions (MCDA) and apply three hard veto gates, which
 *      decide whether AI may be considered at all (and how much).
 *   2. For each of three options (process fix, copilot, automation), find the
 *      best match in the company's catalog.json that passes integration,
 *      control and budget checks, and simulate its 3-year NPV 10,000 times.
 *   3. Pick a decision that agrees with both the gates and the economics, so a
 *      technically eligible but money-losing option is never recommended.
 *
 * Monte Carlo draws use a seeded generator, so results repeat run to run.
 */
import { validateNumber } from './ingest';
import { registerEvidence } from './process';
import { sha256Hex } from './sha256';
import { median, roundTo, quantileSorted, seededRandom, thousands, triangular } from './stats';
import {
  type Action,
  type Alternative,
  type CatalogOption,
  type EconomicDecision,
  EngineInputError,
  type EvidenceMap,
  type McdaDimensions,
  type OptionKind,
  type Policy,
  type RoiResult,
  type Route,
  type WorkflowPolicy,
  type WorkflowResult,
} from './types';

/**
 * Weights from audit_process/AI_Workforce_Consulting_Architecture.pdf (p. 15):
 * S = .20·Readiness + .15·Repeatability + .20·ErrorTol + .15·Accuracy + .10·Decoupling + .20·LowJudgment.
 */
export const MCDA_WEIGHTS: Record<keyof McdaDimensions, number> = {
  readiness: 0.2,
  repeatability: 0.15,
  error_tolerance: 0.2,
  accuracy: 0.15,
  decoupling: 0.1,
  low_judgment: 0.2,
};

const KINDS: OptionKind[] = ['process', 'copilot', 'automation'];

const DEFAULT_OPTION: Record<OptionKind, string> = {
  process: 'Standardize inputs, clarify ownership, and track exceptions',
  copilot: 'Existing-stack assistance with reviewer sign-off',
  automation: 'Dedicated automation with an exception queue',
};

interface RouteResult {
  route: Route;
  score: number | null;
  dims: McdaDimensions;
  vetoes: string[];
  zone: string;
}

/** 6-dimension MCDA with non-compensatory veto gates and the WORKBank desire–capability zone. */
export function routeWorkflow(
  cfg: WorkflowPolicy,
  result: WorkflowResult,
  weights: Record<keyof McdaDimensions, number>,
  minCases = 5,
): RouteResult {
  const m = result.metrics;
  const readiness = m.input_ready_pct;
  const repeatability = m.most_common_trace_pct;
  const dims: McdaDimensions = {
    readiness: readiness !== null ? roundTo(readiness / 10, 2) : null,
    repeatability: repeatability !== null ? roundTo(repeatability / 10, 2) : null,
    error_tolerance: cfg.error_tolerance,
    accuracy: cfg.accuracy,
    decoupling: cfg.decoupling,
    low_judgment: cfg.low_judgment,
  };

  if (!result.eligible || m.readiness_observed_cases < minCases || m.readiness_observed_cases * 2 < m.completed_cases + m.open_cases) {
    return { route: 'INSUFFICIENT_DATA', score: null, dims, vetoes: ['Insufficient case or readiness observation coverage'], zone: 'Low Priority' };
  }
  if (Object.values(dims).some((v) => v === null)) {
    return { route: 'INSUFFICIENT_DATA', score: null, dims, vetoes: ['Missing MCDA scoring inputs'], zone: 'Low Priority' };
  }

  const score = roundTo(
    (Object.keys(weights) as (keyof McdaDimensions)[]).reduce((s, k) => s + (dims[k] as number) * weights[k], 0),
    2,
  );
  const desire = cfg.stakeholder_desire ?? 0;
  const zone =
    score >= 7 && desire >= 3.5
      ? 'Automation Green Light'
      : score >= 7
        ? 'Automation Red Light'
        : desire >= 3.5
          ? 'R&D / Redesign Opportunity'
          : 'Low Priority';
  const vetoes: string[] = [];

  // Gate 1: data and workflow readiness.
  if (readiness! < 40) vetoes.push(`Data Readiness Veto: input readiness ${readiness!}% < 40% threshold`);
  if (cfg.decoupling !== null && cfg.decoupling < 3.5) {
    vetoes.push(`Workflow Decoupling Veto: decoupling ${cfg.decoupling}/10 < 3.5 threshold`);
  }
  if (vetoes.length) return { route: 'PROCESS_REDESIGN_FIRST', score, dims, vetoes, zone: 'R&D / Redesign Opportunity' };

  // Gate 2: risk and human judgment.
  if (cfg.error_tolerance! <= 3) vetoes.push(`Error Tolerance Veto: ${cfg.error_tolerance!}/10 <= 3.0 (prohibits H1–H2 full automation)`);
  if (cfg.low_judgment! <= 3) vetoes.push(`Human Judgment Veto: low-judgment score ${cfg.low_judgment!}/10 <= 3.0 (prohibits H1–H2)`);
  if (vetoes.length) return { route: score >= 4.2 ? 'AUGMENT_COPILOT_H3_H4' : 'HUMAN_ONLY_H5', score, dims, vetoes, zone };

  // Gate 3: green-light automation.
  if (score >= 7.5 && desire >= 3.5) return { route: 'AUTOMATE_H1_H2', score, dims, vetoes: [], zone: 'Automation Green Light' };
  if (score >= 7.5) vetoes.push(`WORKBank Desire Gate: stakeholder desire ${desire}/5 < 3.5 (Red Light zone)`);
  return { route: score >= 4.2 ? 'AUGMENT_COPILOT_H3_H4' : 'HUMAN_ONLY_H5', score, dims, vetoes, zone };
}

function checkRange(values: number[], name: string): [number, number, number] {
  if (!Array.isArray(values) || values.length !== 3) throw new EngineInputError(`${name} requires three numbers.`);
  const [lo, mode, hi] = values.map((v) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new EngineInputError(`${name} values must be between 0 and 1.`);
    return v;
  });
  if (!(lo <= mode && mode <= hi)) throw new EngineInputError(`${name} must be ascending.`);
  return [lo, mode, hi];
}

/**
 * Forrester TEI-style Monte Carlo over 3 years: triangular efficiency gain,
 * review (QA) overhead and recapture of freed time; 45% / 85% / 100% adoption;
 * discounted at the policy rate. Returns null without volume and wage inputs.
 */
export function monteCarloTei(
  policy: Policy,
  workflow: string,
  cfg: Pick<WorkflowPolicy, 'annual_cases' | 'minutes_per_case' | 'base_hourly_usd'>,
  option: Pick<CatalogOption, 'id' | 'efficiency' | 'qa' | 'implementation_usd' | 'training_usd' | 'annual_usd'>,
  simulations = 10_000,
  seed = 42,
  extraAnnualBenefit = 0,
): RoiResult | null {
  if (cfg.annual_cases == null || cfg.minutes_per_case == null || cfg.base_hourly_usd == null) return null;
  const eff = checkRange(option.efficiency, 'efficiency');
  const qaR = checkRange(option.qa, 'qa');

  const rand = seededRandom(seed + parseInt(sha256Hex(`${workflow}:${option.id}`).slice(0, 6), 16));
  const gain = triangular(rand, ...eff, simulations);
  const qa = triangular(rand, ...qaR, simulations);
  const recapture = triangular(rand, 0.2, 0.3, 0.45, simulations);

  const baselineHours = (cfg.annual_cases * cfg.minutes_per_case) / 60;
  const burden = policy.wage_burden ?? 1.35;
  const discount = policy.discount_rate ?? 0.1;
  const upfront = Number(option.implementation_usd) + Number(option.training_usd);
  const annual = Number(option.annual_usd);
  const adoption = [0.45, 0.85, 1.0];

  const netHours = new Float64Array(simulations);
  const value = new Float64Array(simulations);
  const npv = new Float64Array(simulations).fill(-upfront);
  const running = new Float64Array(simulations).fill(-upfront);
  const payback = new Float64Array(simulations).fill(NaN);
  for (let s = 0; s < simulations; s++) {
    netHours[s] = baselineHours * (gain[s] - qa[s]);
    value[s] = netHours[s] * (netHours[s] >= 0 ? recapture[s] : 1) * cfg.base_hourly_usd * burden;
  }
  let pvCosts = upfront;
  adoption.forEach((ramp, idx) => {
    const year = idx + 1;
    const df = (1 + discount) ** year;
    pvCosts += annual / df;
    for (let s = 0; s < simulations; s++) {
      const flow = value[s] * ramp + extraAnnualBenefit - annual;
      npv[s] += flow / df;
      if (Number.isNaN(payback[s]) && running[s] < 0 && running[s] + flow >= 0) {
        payback[s] = (year - 1) * 12 + (12 * -running[s]) / (flow !== 0 ? flow : 1);
      }
      if (year === 1 && upfront === 0 && flow >= 0) payback[s] = 0;
      running[s] += flow;
    }
  });

  const sortedNpv = Float64Array.from(npv).sort();
  const roiPct = Float64Array.from(npv, (v) => (100 * v) / Math.max(pvCosts, 1)).sort();
  const paid = Array.from(payback).filter(Number.isFinite);
  const positive = npv.reduce((n, v) => n + (v > 0 ? 1 : 0), 0) / simulations;
  const recaptured = Array.from(netHours, (h, s) => Math.max(0, h) * recapture[s]);
  const savings = Array.from(value, (v) => Math.max(0, v) + extraAnnualBenefit);

  return {
    p10_usd: roundTo(quantileSorted(sortedNpv, 0.1), 2),
    p50_usd: roundTo(quantileSorted(sortedNpv, 0.5), 2),
    p90_usd: roundTo(quantileSorted(sortedNpv, 0.9), 2),
    roi_p10_pct: roundTo(quantileSorted(roiPct, 0.1), 1),
    roi_p50_pct: roundTo(quantileSorted(roiPct, 0.5), 1),
    roi_p90_pct: roundTo(quantileSorted(roiPct, 0.9), 1),
    prob_positive_pct: roundTo(positive * 100, 2),
    passes_80pct_gate: positive >= 0.8,
    payback_pct: roundTo((paid.length / simulations) * 100, 1),
    conditional_median_payback_months: paid.length ? roundTo(median(paid), 2) : null,
    median_year3_recaptured_hours: roundTo(median(recaptured), 2),
    median_annual_savings_usd: roundTo(median(savings), 2),
    annual_baseline_cases: cfg.annual_cases,
    baseline_minutes_per_case: cfg.minutes_per_case,
    base_hourly_usd: cfg.base_hourly_usd,
    upfront_usd: upfront,
    annual_usd: annual,
    trials: simulations,
    adoption_by_year: adoption,
    discount_rate: discount,
    wage_burden: burden,
    recapture_range: [0.2, 0.3, 0.45],
    efficiency_range: option.efficiency,
    review_overhead_range: option.qa,
  };
}

const tokenize = (text: string) => (text || '').toLowerCase().match(/[a-z0-9]+/g) ?? [];

function counts(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  tokens.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1));
  return m;
}

/** Hybrid BM25 + TF-IDF cosine ranking fused with Reciprocal Rank Fusion (k = 60). */
export function hybridBm25RrfRank(query: string, candidates: CatalogOption[]): [CatalogOption, number][] {
  if (!candidates.length) return [];
  const q = tokenize(query);
  if (!q.length) return candidates.map((c) => [c, 1]);
  const docs = candidates.map((c) =>
    tokenize(
      [c.workflow, c.kind, c.vendor, c.title, c.description, (c.integrations ?? []).join(' '), (c.skills ?? []).join(' ')]
        .map((v) => String(v ?? ''))
        .join(' '),
    ),
  );
  const N = docs.length;
  const avgdl = docs.reduce((s, d) => s + d.length, 0) / Math.max(N, 1);
  const df = new Map<string, number>();
  docs.forEach((d) => new Set(d).forEach((t) => df.set(t, (df.get(t) ?? 0) + 1)));

  const k1 = 1.5;
  const b = 0.75;
  const bm25 = docs.map((d) => {
    const tf = counts(d);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t) ?? 0;
      if (!f) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += (idf * (f * (k1 + 1))) / (f + k1 * (1 - b + (b * d.length) / Math.max(avgdl, 1)));
    }
    return score;
  });

  const weight = (t: string, c: number) => c * Math.log(1 + N / (1 + (df.get(t) ?? 0)));
  const qVec = new Map([...counts(q)].map(([t, c]) => [t, weight(t, c)]));
  const qNorm = Math.sqrt([...qVec.values()].reduce((s, v) => s + v * v, 0)) || 1;
  const cos = docs.map((d) => {
    const dVec = new Map([...counts(d)].map(([t, c]) => [t, weight(t, c)]));
    const dNorm = Math.sqrt([...dVec.values()].reduce((s, v) => s + v * v, 0)) || 1;
    let dot = 0;
    qVec.forEach((v, t) => (dot += v * (dVec.get(t) ?? 0)));
    return dot / (qNorm * dNorm);
  });

  const rankOf = (scores: number[]) => {
    const order = scores.map((_, i) => i).sort((x, y) => scores[y] - scores[x]);
    const rank = new Array<number>(N);
    order.forEach((idx, r) => (rank[idx] = r + 1));
    return rank;
  };
  const bmRank = rankOf(bm25);
  const cosRank = rankOf(cos);
  const fused = candidates.map((c, i): [CatalogOption, number] => [c, roundTo((1 / (60 + bmRank[i]) + 1 / (60 + cosRank[i])) * 100, 3)]);
  return fused.sort((x, y) => y[1] - x[1]);
}

/** The company's catalog with duplicate and missing IDs dropped (first entry wins), as copies. */
function uniqueCatalog(catalog: CatalogOption[]): CatalogOption[] {
  const seen = new Set<string>();
  const out: CatalogOption[] = [];
  for (const item of catalog) {
    const id = String(item?.id ?? '');
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push({ ...item });
    }
  }
  return out;
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Steps 8–9: constraint-filtered vendor matching, 3-option framing and economically consistent decisions. */
export function evaluateSolutions(
  policy: Policy,
  workflows: Record<string, WorkflowResult>,
  companyCatalog: CatalogOption[],
  evidence: EvidenceMap,
  opts: { simulations: number; seed: number; minCases: number },
): Action[] {
  const weights = MCDA_WEIGHTS;
  const catalog = uniqueCatalog(companyCatalog);
  for (const o of catalog) {
    if (!(KINDS as string[]).includes(o.kind)) throw new EngineInputError(`Invalid catalog kind: ${o.kind}`);
    for (const k of ['implementation_usd', 'training_usd', 'annual_usd', 'weeks'] as const) o[k] = validateNumber(o[k], `${o.id} ${k}`);
  }
  const controls = policy.required_controls ?? [];
  const hasBudget = policy.budget_annual_usd !== undefined && policy.budget_upfront_usd !== undefined;
  const actions: Action[] = [];

  for (const [name, result] of Object.entries(workflows)) {
    const cfg = policy.workflows[name];
    const { route, score, dims, vetoes, zone } = routeWorkflow(cfg, result, weights, opts.minCases);
    const artifact = cfg.required_artifact ?? null;
    const missingArtifact = !!(result.eligible && artifact && (result.metrics.missing_artifacts || 0) > 0);
    const integrations = cfg.integrations ?? [];

    const alternatives: Alternative[] = KINDS.map((kind) => {
      const allowed =
        kind === 'process' ||
        (kind === 'copilot' && (route === 'AUGMENT_COPILOT_H3_H4' || route === 'AUTOMATE_H1_H2')) ||
        (kind === 'automation' && route === 'AUTOMATE_H1_H2');
      const candidates = allowed ? catalog.filter((o) => (o.workflow === name || o.workflow === '*') && o.kind === kind) : [];
      const query = `${name} ${cfg.stage ?? ''} ${cfg.owner ?? ''} ${integrations.join(' ')} ${kind}`;

      const rows: [CatalogOption, RoiResult | null, number][] = [];
      const rejected = new Map<string, number>();
      const reject = (r: string) => rejected.set(r, (rejected.get(r) ?? 0) + 1);
      for (const [v, rrf] of hybridBm25RrfRank(query, candidates)) {
        const block: string[] = [];
        if (v.verified !== true) block.push('Catalog entry unverified');
        if (!integrations.every((i) => (v.integrations ?? []).includes(i))) block.push('Required integration absent');
        if (kind !== 'process' && !controls.every((c) => (v.controls ?? []).includes(c))) block.push('Required control absent');
        if (kind !== 'process' && !hasBudget) block.push('Budget assumptions absent');
        if (v.annual_usd > (policy.budget_annual_usd ?? Infinity) || v.implementation_usd + v.training_usd > (policy.budget_upfront_usd ?? Infinity)) {
          block.push('Budget exceeded');
        }
        if (block.length) {
          block.forEach(reject);
          continue;
        }
        const roi = monteCarloTei(policy, name, cfg, v, opts.simulations, opts.seed);
        if (kind === 'automation' && (!roi || !roi.passes_80pct_gate)) {
          reject('Automation requires at least 80% simulated positive NPV');
          continue;
        }
        rows.push([v, roi, rrf]);
      }
      rows.sort((x, y) => {
        const px = x[1] ? x[1].p50_usd : -Infinity;
        const py = y[1] ? y[1].p50_usd : -Infinity;
        return py - px || y[2] - x[2] || (x[0].id < y[0].id ? -1 : x[0].id > y[0].id ? 1 : 0);
      });
      const [match, roi, rrf] = rows.length && allowed ? rows[0] : [null, null, 0];
      const status: Alternative['status'] = !allowed
        ? 'Blocked by workflow gate'
        : match && roi
          ? 'Modeled option'
          : match
            ? 'Insufficient ROI inputs'
            : 'Catalog match unavailable';
      return {
        kind,
        vendor: match?.vendor ?? (kind === 'process' ? 'Internal Playbook' : '—'),
        option: match?.title ?? DEFAULT_OPTION[kind],
        description: match?.description ?? '',
        status,
        id: match?.id ?? null,
        weeks: match?.weeks ?? null,
        pricing_basis: match?.pricing_basis ?? null,
        rrf_match_score: match ? rrf : null,
        compliance: match?.compliance ?? [],
        skills: [...(match?.skills ?? [])],
        esco_deltas: match?.esco_deltas ?? [],
        entry_level_training:
          match && cfg.entry_level && kind !== 'process'
            ? 'Enforce supervised manual apprenticeship cases, output-verification rotations, and AI-supervision training before independent work.'
            : '',
        roi,
        exclusions: allowed ? [...rejected.keys()].sort() : [],
        finance_evidence: roi
          ? registerEvidence(evidence, `roi:${name}:${kind}`, `${name} · ${kind} Forrester TEI Monte Carlo`, { ...roi })
          : null,
      };
    });

    // Decisions agree with both the gates and the economics.
    const positive = alternatives.filter((a) => a.roi && a.roi.p50_usd > 0);
    const purchaseAllowed = result.eligible && !missingArtifact;
    const recommended = purchaseAllowed && positive.length ? positive.reduce((best, a) => (a.roi!.p50_usd > best.roi!.p50_usd ? a : best)) : null;
    const kpi = result.kpi.toLowerCase();

    let decision: EconomicDecision;
    let nextStep: string;
    let d30: string;
    let d60: string;
    let d90: string;
    if (route === 'INSUFFICIENT_DATA') {
      decision = 'INSUFFICIENT_DATA';
      nextStep = 'Collect representative cases, validate workflow constraints, and rerun the assessment.';
      d30 = nextStep;
      d60 = 'Confirm system-of-record logging and required input fields.';
      d90 = `Re-baseline ${kpi} once >= ${opts.minCases} clean cases are observed.`;
    } else if (missingArtifact && artifact) {
      decision = 'FIX_HANDOFF_BEFORE_AI';
      nextStep = `Require ${artifact.activity} in ${artifact.source} before handoff. Assign an escalation owner and remeasure completion before piloting AI.`;
      d30 = nextStep;
      d60 = 'Enforce mandatory CRM validation gate and measure handoff compliance weekly.';
      d90 = `Review ${kpi} against the ${result.metrics.median_elapsed_hours === null ? '—' : result.metrics.median_elapsed_hours}h baseline before any copilot spend.`;
    } else if (route === 'PROCESS_REDESIGN_FIRST') {
      decision = 'VETOED_REDESIGN_FIRST';
      nextStep = 'Vetoed for AI: standardize unstructured inputs and workflow decoupling before evaluating software.';
      d30 = nextStep;
      d60 = `Deploy ${(recommended ? recommended.option : DEFAULT_OPTION.process).toLowerCase()}.`;
      d90 = 'Re-audit input readiness (target >= 75%) before unlocking Copilot evaluation.';
    } else if (recommended && recommended.kind !== 'process') {
      decision = 'RECOMMENDED_AI_PILOT';
      nextStep = `Approve ${title(recommended.kind)} pilot (${recommended.vendor}; P50 NPV +$${thousands(recommended.roi!.p50_usd)}, ${recommended.roi!.prob_positive_pct}% positive).`;
      d30 = `Configure ${recommended.vendor} sandbox with human-in-the-loop review and audit logging.`;
      d60 = 'Run controlled 4-week cohort pilot with entry-level output-verification rotation.';
      d90 = `Scale if ${kpi} and QA overhead stay inside Forrester TEI bounds.`;
    } else if (recommended) {
      decision = 'RECOMMENDED_PROCESS_FIX';
      nextStep = `Execute low-cost process redesign (${recommended.vendor}; P50 NPV +$${thousands(recommended.roi!.p50_usd)}); defer AI tooling.`;
      d30 = nextStep;
      d60 = 'Standardize checklists and track exception queues.';
      d90 = `Verify ${kpi} improvement before revisiting AI options.`;
    } else if (!alternatives.some((alt) => alt.roi)) {
      // Nothing was modeled: no catalog options for this workflow, or none had the inputs ROI needs.
      decision = 'INSUFFICIENT_DATA';
      nextStep = `No solution options could be compared for ${name}. Add options for it to catalog.json (or fill in annual_cases, minutes_per_case and base_hourly_usd in policy.json) and rerun.`;
      d30 = nextStep;
      d60 = 'Price at least one process fix and, if the gates allow, one copilot option.';
      d90 = `Re-run the assessment and compare options against the ${kpi} baseline.`;
    } else {
      // Technically suitable, but nothing clears a positive P50 NPV at today's volume.
      decision = 'DEFER_LOW_ROI';
      const cases = thousands(cfg.annual_cases ?? 0);
      nextStep = `Technically eligible (${route.replace(/_/g, ' ')}, score ${score === null ? '—' : score}), but standalone tooling is economically unviable at ${cases} cases/yr (negative P50 NPV). Defer purchase and use existing-stack hygiene.`;
      d30 = `Do NOT purchase dedicated vendor tooling at ${cases} cases/yr; standardize inputs in existing CRM/docs.`;
      d60 = 'Document lightweight SOP templates and track baseline volume growth.';
      d90 = 'Re-run ROI model only if annual volume grows >= 3× or capabilities bundle at $0 marginal license cost.';
    }

    actions.push({
      workflow: name,
      stage: result.stage,
      owner: result.owner,
      kpi: result.kpi,
      route,
      economic_decision: decision,
      score,
      dimensions: dims,
      veto_reasons: vetoes,
      workbank_zone: zone,
      evidence: result.evidence,
      next_step: nextStep,
      recommended_option: recommended ? recommended.option : DEFAULT_OPTION.process,
      recommended_vendor: recommended ? recommended.vendor : 'Internal Process Playbook',
      recommended_kind: recommended ? recommended.kind : 'process',
      recommended_p50_usd: recommended ? recommended.roi!.p50_usd : null,
      roadmap_90d: { days_1_30: d30, days_31_60: d60, days_61_90: d90 },
      alternatives,
      hitl_status: 'pending',
    });
  }

  // Most urgent first: judged workflows, missing artifacts, more findings, higher value.
  const key = (a: Action) => {
    const w = workflows[a.workflow];
    return [w.eligible ? 0 : 1, -(w.metrics.missing_artifacts || 0), -w.findings.length, -(a.recommended_p50_usd || -1e9)];
  };
  return actions.sort((x, y) => {
    const kx = key(x);
    const ky = key(y);
    for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) return kx[i] - ky[i];
    return x.workflow < y.workflow ? -1 : x.workflow > y.workflow ? 1 : 0;
  });
}
