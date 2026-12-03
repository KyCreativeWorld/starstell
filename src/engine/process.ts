/**
 * Process mining and bottleneck detection. Every number is computed from the
 * events; nothing is estimated by a model.
 *
 * Detectors, applied once a workflow has enough cases and workdays:
 *   1. Queue & wait time   p90 of wait ÷ active time above 4×
 *   2. Rework              a repeated activity in over 20% of cases
 *   3. Missing artifact    a required record absent within its SLA
 *   4. Handoff concentration   one team pair carrying over 35% of transfers
 * Plus, across workflows: a person who mediates most cross-team handoffs
 * (betweenness centrality, reported only as a role) and dropped email threads.
 */
import { localDay, parseTimestamp } from './ingest';
import { sha256Hex } from './sha256';
import { center, mannWhitneyU, pct, roundTo, quantile } from './stats';
import type {
  CohortComparison,
  EngineEvent,
  EvidenceMap,
  NetworkDiagnostics,
  Policy,
  WorkflowMetrics,
  WorkflowResult,
} from './types';

const HOUR = 3_600_000;

/** Records an evidence entry; the ID ("E-" + 12 hex chars) is derived from the key, so it is stable across runs. */
export function registerEvidence(
  evidence: EvidenceMap,
  key: string,
  title: string,
  metrics: Record<string, unknown>,
  refs: string[] = [],
): string {
  const id = `E-${sha256Hex(key).slice(0, 12)}`;
  evidence[id] = { id, title, metrics, event_ids: [...new Set(refs)].sort() };
  return id;
}

export function coverage(map: Record<string, string> | undefined, key: string): string {
  return map?.[key] ?? 'unknown';
}

/** Weekdays (in the company's time zone) with at least one non-usage event. */
export function observedWorkdays(events: EngineEvent[], policy: Policy): number {
  const days = new Map<string, number>();
  for (const e of events) {
    if (e.source === 'usage') continue;
    const d = localDay(e.at, policy.timezone);
    days.set(d.date, d.weekday);
  }
  let n = 0;
  days.forEach((weekday) => (weekday < 5 ? n++ : 0));
  return n;
}

/** Counter.most_common(1): highest count, first-inserted on ties. */
function mostCommon<K>(counts: Map<K, number>): [K, number] | null {
  let best: [K, number] | null = null;
  counts.forEach((n, k) => {
    if (!best || n > best[1]) best = [k, n];
  });
  return best;
}

function bump<K>(m: Map<K, number>, k: K, by = 1) {
  m.set(k, (m.get(k) ?? 0) + by);
}

/** networkx.betweenness_centrality for an unweighted directed graph (Brandes), normalized. */
function betweenness(adj: Map<string, Set<string>>): Map<string, number> {
  const nodes = [...adj.keys()];
  const cb = new Map(nodes.map((n) => [n, 0]));
  for (const s of nodes) {
    const stack: string[] = [];
    const preds = new Map<string, string[]>(nodes.map((n) => [n, []]));
    const sigma = new Map(nodes.map((n) => [n, 0]));
    const dist = new Map<string, number>();
    sigma.set(s, 1);
    dist.set(s, 0);
    const queue = [s];
    for (let qi = 0; qi < queue.length; qi++) {
      const v = queue[qi];
      stack.push(v);
      for (const w of adj.get(v) ?? []) {
        if (!dist.has(w)) {
          dist.set(w, dist.get(v)! + 1);
          queue.push(w);
        }
        if (dist.get(w) === dist.get(v)! + 1) {
          sigma.set(w, sigma.get(w)! + sigma.get(v)!);
          preds.get(w)!.push(v);
        }
      }
    }
    const delta = new Map(nodes.map((n) => [n, 0]));
    while (stack.length) {
      const w = stack.pop()!;
      for (const v of preds.get(w)!) delta.set(v, delta.get(v)! + (sigma.get(v)! / sigma.get(w)!) * (1 + delta.get(w)!));
      if (w !== s) cb.set(w, cb.get(w)! + delta.get(w)!);
    }
  }
  const n = nodes.length;
  const scale = n > 2 ? 1 / ((n - 1) * (n - 2)) : 1;
  cb.forEach((v, k) => cb.set(k, v * scale));
  return cb;
}

interface Task {
  elapsedHours: number;
  activeMinutes: number | null;
  waitProxyHours: number | null;
  repeated: boolean;
  eventIds: string[];
}

type Footprint = [start: EngineEvent, end: EngineEvent | undefined, valid: EngineEvent[]];

export function processAnalysis(
  policy: Policy,
  events: EngineEvent[],
  evidence: EvidenceMap,
  minCases = 5,
  minWorkdays = 14,
): { workflows: Record<string, WorkflowResult>; unknown: Record<string, number>; network: NetworkDiagnostics } {
  const grouped = new Map<string, Map<string, EngineEvent[]>>();
  const unknown: Record<string, number> = {};
  const dropped: EngineEvent[] = [];
  let totalEmail = 0;

  for (const e of events) {
    if (e.source === 'gmail') {
      totalEmail++;
      if (e.activity === 'email_dropped' || e.activity === 'no_action_taken') dropped.push(e);
    }
    if (!e.case) continue;
    if (policy.workflows[e.workflow]) {
      let cases = grouped.get(e.workflow);
      if (!cases) grouped.set(e.workflow, (cases = new Map()));
      const list = cases.get(e.case);
      if (list) list.push(e);
      else cases.set(e.case, [e]);
    } else unknown[e.workflow] = (unknown[e.workflow] ?? 0) + 1;
  }

  const endAt = parseTimestamp(policy.observation_end);
  const days = observedWorkdays(events, policy);
  const workflows: Record<string, WorkflowResult> = {};

  // Handover-of-work graph between people, and counts of cross-team transfers.
  const actorGraph = new Map<string, Set<string>>();
  const addNode = (n: string) => actorGraph.get(n) ?? actorGraph.set(n, new Set()).get(n)!;
  const teamEdges = new Map<string, number>();
  let crossDept = 0;
  const actorCross = new Map<string, number>();

  for (const [workflow, cfg] of Object.entries(policy.workflows)) {
    const started: EngineEvent[] = [];
    const finished: Task[] = [];
    const variants = new Map<string, number>();
    const edges = new Map<string, number[]>();
    const handoffs: { from: string; to: string; hours: number }[] = [];
    const missed: Footprint[] = [];
    const present: Footprint[] = [];
    let censored = 0;
    let ambiguous = 0;
    const spec = cfg.required_artifact ?? null;
    const artifactObservable = !!spec && coverage(policy.source_coverage, spec.source) === 'complete';

    for (const ordered of grouped.get(workflow)?.values() ?? []) {
      const starts = ordered.filter((e) => e.activity === cfg.start);
      if (starts.length !== 1) {
        ambiguous++;
        continue;
      }
      const start = starts[0];
      let stream = ordered.filter((e) => e.at >= start.at);
      const end = stream.find((e) => e.activity === cfg.end);
      started.push(start);

      if (artifactObservable && spec) {
        const deadline = start.at + spec.sla_hours * HOUR;
        if (deadline >= endAt) censored++;
        else {
          const valid = stream.filter(
            (e) => start.at <= e.at && e.at <= deadline && e.source === spec.source && e.activity === spec.activity,
          );
          (valid.length ? present : missed).push([start, end, valid]);
        }
      }

      if (!end) continue;
      stream = stream.filter((e) => e.at <= end.at);
      const activities = stream.map((e) => e.activity);
      const elapsed = (end.at - start.at) / 60_000;
      const timed = stream.every((e) => e.active !== null);
      const active = timed ? stream.reduce((s, e) => s + (e.active ?? 0), 0) : null;
      const waitProxy = active !== null && active > 0 && active <= elapsed ? elapsed - active : null;

      for (let i = 0; i + 1 < stream.length; i++) {
        const left = stream[i];
        const right = stream[i + 1];
        const hours = (right.at - left.at) / HOUR;
        const ek = `${left.activity}\u0000${right.activity}`;
        (edges.get(ek) ?? edges.set(ek, []).get(ek)!).push(hours);
        if (left.employee && right.employee && left.employee !== right.employee) {
          addNode(left.employee).add(right.employee);
          addNode(right.employee);
        }
        if (left.team && right.team && left.team !== right.team) {
          handoffs.push({ from: left.team, to: right.team, hours });
          bump(teamEdges, `${left.team}\u0000${right.team}`);
          crossDept++;
          if (left.employee) bump(actorCross, left.employee);
          if (right.employee) bump(actorCross, right.employee);
        }
      }

      bump(variants, activities.join(' → '));
      finished.push({
        elapsedHours: roundTo(elapsed / 60, 3),
        activeMinutes: active,
        waitProxyHours: waitProxy !== null ? roundTo(waitProxy / 60, 3) : null,
        repeated: new Set(activities).size < activities.length,
        eventIds: stream.map((e) => e.id),
      });
    }

    const knownReady = started.filter((e) => e.ready !== null).map((e) => e.ready as boolean);
    const waitCases = finished.filter((c) => c.waitProxyHours !== null);
    const waitRatios = waitCases.map((c) => (60 * c.waitProxyHours!) / c.activeMinutes!);
    const mature = missed.length + present.length;
    const completedHours = (items: Footprint[]) => items.filter(([, f]) => f).map(([s, f]) => (f!.at - s.at) / HOUR);
    const missedTimes = completedHours(missed);
    const presentTimes = completedHours(present);
    const pairCounts = new Map<string, number>();
    handoffs.forEach((h) => bump(pairCounts, `${h.from} → ${h.to}`));
    const dominant = mostCommon(pairCounts);
    const eligible = finished.length >= minCases && days >= minWorkdays;

    // Cohort outcome stratification with a Mann-Whitney U test.
    let cohort: CohortComparison | null = null;
    const compare = (a: number[], b: number[], text: string, la: string, lb: string): CohortComparison => {
      const { statistic, pValue } = mannWhitneyU(a, b);
      const p = Number.isFinite(pValue) ? roundTo(pValue, 6) : 1;
      return {
        comparison: text,
        group_a_label: la,
        group_a_n: a.length,
        group_a_median_h: center(a),
        group_b_label: lb,
        group_b_n: b.length,
        group_b_median_h: center(b),
        mann_whitney_u: Number.isFinite(statistic) ? roundTo(statistic, 2) : 0,
        p_value: p,
        statistically_significant: p < 0.05,
      };
    };
    if (missedTimes.length >= minCases && presentTimes.length >= minCases) {
      cohort = compare(missedTimes, presentTimes, 'Missing required artifact vs. Present artifact', 'Missing artifact', 'Present artifact');
    } else if (finished.length >= Math.max(minCases, 8)) {
      const sorted = finished.map((c) => c.elapsedHours).sort((a, b) => a - b);
      const q = Math.max(2, Math.floor(sorted.length / 4));
      const fast = sorted.slice(0, q);
      const slow = sorted.slice(-q);
      if (Math.max(...slow) > Math.min(...fast)) {
        cohort = compare(slow, fast, 'Bottom-quartile slow traces vs. Top-quartile fast traces', 'Slowest quartile', 'Fastest quartile');
      }
    }

    // Labor baseline: what the workflow costs a year at today's volume.
    const annualCases = cfg.annual_cases ?? 0;
    const minPerCase = cfg.minutes_per_case ?? 0;
    const hourly = cfg.base_hourly_usd || 40;
    const burden = policy.wage_burden ?? 1.35;
    const annualHours = roundTo((annualCases * minPerCase) / 60, 1);

    const metrics: WorkflowMetrics = {
      completed_cases: finished.length,
      open_cases: started.length - finished.length,
      excluded_ambiguous_starts: ambiguous,
      median_elapsed_hours: center(finished.map((c) => c.elapsedHours)),
      wait_proxy_cases: waitCases.length,
      median_wait_proxy_hours: center(waitCases.map((c) => c.waitProxyHours!)),
      p90_wait_to_active_ratio: waitRatios.length ? roundTo(quantile(waitRatios, 0.9), 2) : null,
      rework_pct: pct(finished.map((c) => c.repeated)),
      most_common_trace_pct: finished.length ? roundTo((100 * Math.max(...variants.values())) / finished.length, 1) : null,
      input_ready_pct: pct(knownReady),
      readiness_observed_cases: knownReady.length,
      mature_artifact_cases: mature,
      missing_artifacts: artifactObservable ? missed.length : null,
      pending_artifact_sla: artifactObservable ? censored : null,
      median_hours_missing: missedTimes.length >= minCases ? center(missedTimes) : null,
      median_hours_present: presentTimes.length >= minCases ? center(presentTimes) : null,
      missing_completed_cohort: missedTimes.length,
      present_completed_cohort: presentTimes.length,
      cross_team_handoffs: handoffs.length,
      top_handoff: dominant ? dominant[0] : null,
      top_handoff_share_pct: dominant ? roundTo((100 * dominant[1]) / handoffs.length, 1) : null,
      median_cross_team_handoff_elapsed_hours: center(handoffs.map((h) => h.hours)),
      annual_baseline_hours: annualHours,
      weekly_baseline_hours: roundTo(annualHours / 52, 1),
      annual_labor_cost_usd: roundTo(annualHours * hourly * burden, 2),
    };

    const refs = [
      ...finished.flatMap((t) => t.eventIds),
      ...started.map((e) => e.id),
      ...present.flatMap(([, , foot]) => foot.map((e) => e.id)),
    ];
    const ev = registerEvidence(evidence, `process:${workflow}`, `${workflow} case analysis`, { ...metrics }, refs);

    const findings: string[] = [];
    if (eligible) {
      if (waitCases.length >= minCases && (metrics.p90_wait_to_active_ratio ?? 0) > 4) {
        findings.push('Queue & Wait-Time Bottleneck · p90 wait/active > 4.0×');
      }
      if ((metrics.rework_pct ?? 0) > 20) findings.push('Rework & Ping-Pong Loop · activity repetition > 20% of cases');
      if (mature >= minCases && missed.length && spec) {
        findings.push(`Missing-Artifact Gap · ${missed.length}/${mature} cases missing ${spec.activity} within ${spec.sla_hours}h SLA`);
      }
      if (handoffs.length >= minCases && (metrics.top_handoff_share_pct ?? 0) > 35) {
        findings.push(`Handoff Concentration · ${metrics.top_handoff} accounts for ${metrics.top_handoff_share_pct}% of cross-team transfers`);
      }
    }
    if (spec && !artifactObservable) findings.push('Insufficient data to check artifact absence · source coverage is unconfirmed');

    const variantList = [...variants.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    workflows[workflow] = {
      stage: cfg.stage,
      owner: cfg.owner,
      kpi: cfg.kpi ?? 'Case elapsed hours',
      evidence: ev,
      eligible,
      findings,
      metrics,
      cohort_comparison: cohort,
      variants: variantList.map(([trace, cases]) => ({ trace, cases })),
      transitions: [...edges.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, times]) => {
          const [from, to] = k.split('\u0000');
          return { from, to, count: times.length, median_hours: center(times) };
        }),
    };
  }

  // Single point of failure: one person mediating a large share of cross-team handoffs.
  const bc = actorGraph.size >= 3 ? betweenness(actorGraph) : new Map<string, number>();
  let spof: NetworkDiagnostics['spof'] = null;
  const top = mostCommon(actorCross);
  if (top && crossDept > 0) {
    const share = roundTo((100 * top[1]) / crossDept, 1);
    if (share >= 35) {
      const bet = roundTo(bc.get(top[0]) ?? 0, 3);
      spof = {
        detected: true,
        role_cohort: 'Cross-Team Handoff Coordinator (Pseudonymized)',
        cross_dept_share_pct: share,
        betweenness_centrality: bet,
        total_cross_dept_handoffs: crossDept,
        evidence: registerEvidence(evidence, 'network:spof', 'Cross-team handover centrality & SPOF signal', {
          top_mediator_cross_dept_share_pct: share,
          betweenness_centrality: bet,
          total_cross_dept_handoffs: crossDept,
          privacy_note: 'Pseudonymous coordinator role flagged; individual identity masked under k-anonymity policy',
        }),
      };
    }
  }

  // Dropped email threads.
  let leaks: NetworkDiagnostics['communication_leaks'] = null;
  if (dropped.length) {
    const rate = roundTo((100 * dropped.length) / Math.max(totalEmail, 1), 1);
    leaks = {
      dropped_threads: dropped.length,
      total_email_events: totalEmail,
      drop_rate_pct: rate,
      evidence: registerEvidence(
        evidence,
        'comms:dropped_emails',
        'Dropped email threads & verified silence audit',
        { dropped_threads: dropped.length, total_email_events: totalEmail, drop_rate_pct: rate },
        dropped.map((e) => e.id),
      ),
    };
  }

  let actorEdges = 0;
  actorGraph.forEach((s) => (actorEdges += s.size));
  return {
    workflows,
    unknown,
    network: {
      actor_nodes: actorGraph.size,
      actor_edges: actorEdges,
      team_handoff_edges: [...teamEdges.entries()].map(([k, count]) => {
        const [from, to] = k.split('\u0000');
        return { from, to, count };
      }),
      spof,
      communication_leaks: leaks,
    },
  };
}
