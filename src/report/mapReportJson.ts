/**
 * Reports in other layouts (the demo audit's, a consultant's own) are mapped
 * by the AI into a fixed JSON shape, then built into a Report here. JSON is
 * used rather than asking the AI to copy the Markdown template exactly: every
 * provider can return it reliably (some only return JSON), and a missing
 * heading or a reformatted table can't make the whole report unreadable.
 */
import type { Bottleneck, LabeledValue, Report, SolutionOption, Team } from './types';
import { ReportParseError } from './parseReport';

/** What the AI is asked to return. */
export const REPORT_JSON_GUIDE = `Return ONE JSON object with exactly this shape. Use null (or []) for anything the source doesn't give.

{
  "client": string|null,            // company or client name
  "title": string|null,
  "report_date": string|null,
  "prepared_by": string|null,
  "prepared_for": string|null,
  "engagement_period": string|null, // dates the data covers
  "executive_summary": string|null, // one paragraph: headline findings and money
  "decision_requested": string|null,
  "estimate_basis": string|null,    // the source's "Estimate basis: …" sentence, when its figures are company-wide estimates (see rules)
  "assumptions": [{"label": string, "value": string}],
  "teams": [{"name": string, "headcount": number|null, "employees_affected": number|null, "hours_lost_per_week": number|null}],
  "bottlenecks": [{
    "name": string,
    "teams": [string],                // team or department names, matching "teams" above
    "hours_per_employee_per_week": number|null,
    "employees_affected": number|null,
    "total_hours_per_week": number|null,
    "annual_cost": number|null,       // dollars per year, base case (see rules for estimates)
    "feasibility": "High"|"Medium"|"Low"|null,
    "summary": string|null,           // one sentence
    "what_happens_today": string|null,
    "impact": [{"label": string, "value": string}],   // every figure about it: observed hours, cost ranges, illustrative figures, evidence IDs
    "root_causes": [string],
    "options": [{
      "name": string,
      "type": "AI"|"Process"|"Reskilling"|string|null,
      "how_it_solves": string|null,
      "vendors": string|null,
      "upfront_cost": string|null,
      "ongoing_cost": string|null,
      "annual_savings": string|null,
      "payback": string|null,
      "implementation_time": string|null,
      "risks": string|null,
      "recommended": boolean
    }],
    "recommendation": string|null
  }],
  "notes": [string]                   // data-quality notes and caveats from the source
}

Rules:
- Use only facts stated in the source. Never invent numbers, names, teams or options.
- Every problem the source names is a bottleneck: bottlenecks, opportunities, issues, findings, and the problem behind each recommended fix. List each one once (merge the same problem found in several teams and list all those teams). Include it even when its hours and costs are not available. There must be at least one bottleneck if the source names any problem.
- Each recommended fix becomes an option of the bottleneck it fixes; mark the source's recommended fix "recommended": true.
- Numbers are plain JSON numbers (6.5, 12345), not strings. Use the base case where the source gives low / base / high.
- Company-wide estimates: when the source states its basis in a sentence starting "Estimate basis:" (a sample scaled up to the whole company or team), copy that sentence into "estimate_basis" and fill the number fields with its company-wide base-case estimates: hours_per_employee_per_week (per affected employee), employees_affected, total_hours_per_week and annual_cost for each bottleneck, and headcount, employees_affected and hours_lost_per_week for each team it gives figures for. Put the low / high range and the observed sample figures in "impact" with labels that say so (e.g. {"label": "Estimated annual cost, company-wide (low / base / high)", "value": "$80,000 / $110,000 / $150,000"}).
- Otherwise ("estimate_basis" null): a figure the source marks as not available, partial, extrapolated or illustrative only is NOT a measured value: leave the number field null and put the figure in "impact" with a label that says so (e.g. {"label": "Illustrative annual cost", "value": "$11,045 (low $7,553, high $17,469)"}). Observed figures from a short sample go in "impact" labeled as observed.
- Keep evidence IDs (e.g. F3:R12, E-1a2b3c4d5e6f) in the text where the source cites them.
- The report is read by a CFO. In the text fields (executive_summary, decision_requested, each bottleneck's name, summary, what_happens_today, root_causes and recommendation, and each option's name and how_it_solves), write plain business language: short sentences, money as dollars per year, time as hours per week, no step numbers, internal rule names or technical terms (say "issue" not "bottleneck", "time between bookings" not "bench time", "status meetings and updates" not "status overhead"). Bottleneck names are short, plain descriptions of the problem (at most 6 words). This is rewording only: keep every fact, number and evidence ID, and add nothing the source does not say.
- "decision_requested" is the source's "Decision needed" or "Decision requested" sentence, without that label.`;

const str = (v: unknown): string | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t && !/^(null|n\/?a|—|-|none|not available)$/i.test(t) ? t : undefined;
};
const num = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string' || /^\s*not available/i.test(v)) return undefined;
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(v.replace(/\$/g, ''));
  return m ? Number(m[0].replace(/,/g, '')) : undefined;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const labeled = (v: unknown): LabeledValue[] =>
  arr(v)
    .map(obj)
    .map((x) => ({ label: str(x.label) ?? '', value: str(x.value) ?? '' }))
    .filter((x) => x.label && x.value);

const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
function slug(s: string, taken: Set<string>): string {
  const base = norm(s).replace(/ /g, '-') || 'item';
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  taken.add(id);
  return id;
}

const OPTION_ROWS: [string, string][] = [
  ['type', 'Type'],
  ['how_it_solves', 'How it solves the problem'],
  ['vendors', 'Vendors / programs'],
  ['upfront_cost', 'Upfront cost'],
  ['ongoing_cost', 'Ongoing cost (per year)'],
  ['annual_savings', 'Annual savings'],
  ['payback', 'Payback'],
  ['implementation_time', 'Time to implement'],
  ['risks', 'Risks / dependencies'],
];

/** Builds a Report from the AI's JSON. Throws ReportParseError when it has no bottlenecks. */
export function reportFromJson(json: unknown, fileName: string): Report {
  const j = obj(json);
  const teamIds = new Set<string>();
  const bnIds = new Set<string>();
  const teams: Team[] = [];
  const teamByName = new Map<string, Team>();
  const team = (name: string): Team => {
    const key = norm(name);
    let t = teamByName.get(key);
    if (!t) {
      t = { id: slug(name, teamIds), name, bottleneckIds: [] };
      teamByName.set(key, t);
      teams.push(t);
    }
    return t;
  };
  for (const raw of arr(j.teams).map(obj)) {
    const name = str(raw.name);
    if (!name) continue;
    const t = team(name);
    t.headcount = num(raw.headcount);
    t.employeesAffected = num(raw.employees_affected);
    t.hoursLost = num(raw.hours_lost_per_week);
  }

  const bottlenecks: Bottleneck[] = [];
  arr(j.bottlenecks)
    .map(obj)
    .forEach((raw, i) => {
      const name = str(raw.name);
      if (!name) return;
      const options: SolutionOption[] = arr(raw.options)
        .map(obj)
        .map((o, k): SolutionOption | null => {
          const oname = str(o.name);
          if (!oname) return null;
          const rows = OPTION_ROWS.map(([key, label]) => ({ label, value: str(o[key]) ?? '' })).filter((r) => r.value);
          return {
            letter: String.fromCharCode(65 + k),
            name: oname,
            type: str(o.type),
            howItSolves: str(o.how_it_solves),
            vendors: str(o.vendors),
            upfrontCost: str(o.upfront_cost),
            ongoingCost: str(o.ongoing_cost),
            annualSavings: str(o.annual_savings),
            payback: str(o.payback),
            implementationTime: str(o.implementation_time),
            risks: str(o.risks),
            rows,
            recommended: o.recommended === true,
            alsoSuggested: false,
          };
        })
        .filter((o): o is SolutionOption => !!o)
        .map((o, k) => ({ ...o, letter: String.fromCharCode(65 + k) }));
      const teamNames = arr(raw.teams).map(str).filter((x): x is string => !!x);
      const feas = str(raw.feasibility);
      bottlenecks.push({
        id: slug(name, bnIds),
        rank: i + 1,
        name,
        teamIds: [],
        departmentsText: teamNames.join(', ') || undefined,
        hoursPerEmployee: num(raw.hours_per_employee_per_week),
        employees: num(raw.employees_affected),
        totalHours: num(raw.total_hours_per_week),
        annualCost: num(raw.annual_cost),
        feasibility: feas,
        summary: str(raw.summary),
        whatHappensToday: str(raw.what_happens_today),
        impact: labeled(raw.impact),
        rootCauses: arr(raw.root_causes).map(str).filter((x): x is string => !!x),
        options,
        recommendation: str(raw.recommendation),
      });
      const b = bottlenecks[bottlenecks.length - 1];
      const linked = teamNames.length ? teamNames.map(team) : [team('Unassigned')];
      b.teamIds = linked.map((t) => t.id);
      linked.forEach((t) => t.bottleneckIds.push(b.id));
    });

  if (!bottlenecks.length) {
    throw new ReportParseError('The AI found no bottlenecks, opportunities or issues in this report.');
  }

  // Rank by cost where known, keeping the source's order otherwise.
  bottlenecks.sort((a, b) => (b.annualCost ?? -1) - (a.annualCost ?? -1) || (a.rank ?? 0) - (b.rank ?? 0));
  bottlenecks.forEach((b, i) => (b.rank = i + 1));
  for (const t of teams) {
    if (t.hoursLost !== undefined) continue;
    const sum = bottlenecks.filter((b) => b.teamIds.includes(t.id)).reduce((n, b) => n + (b.totalHours ?? 0), 0);
    if (sum > 0) t.hoursLost = sum;
  }
  const total = (f: (b: Bottleneck) => number | undefined) => {
    const vals = bottlenecks.map(f).filter((v): v is number => v !== undefined);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : undefined;
  };
  const notes = arr(j.notes).map(str).filter((x): x is string => !!x);
  if (teams.some((t) => t.name === 'Unassigned')) notes.push('Some bottlenecks have no team listed, so they appear under "Unassigned".');

  return {
    version: 1,
    fileName,
    importedAt: new Date().toISOString(),
    client: str(j.client),
    title: str(j.title),
    reportDate: str(j.report_date),
    preparedBy: str(j.prepared_by),
    preparedFor: str(j.prepared_for),
    engagementPeriod: str(j.engagement_period),
    executiveSummary: str(j.executive_summary),
    decisionRequested: str(j.decision_requested),
    estimateBasis: str(j.estimate_basis),
    assumptions: labeled(j.assumptions),
    teams,
    bottlenecks,
    totals: { hoursPerWeek: total((b) => b.totalHours), annualCost: total((b) => b.annualCost) },
    notes,
  };
}
