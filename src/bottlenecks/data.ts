/** Pure helpers for the Bottlenecks page: ordering, alerts and heat-map rows. Nothing here invents numbers. */
import type { BadgeTone } from '../components/ui/Badge';
import type { Action, McdaDimensions, Route } from '../engine/types';
import { formatMoney } from '../report/format';
import { feasibilityLevel } from '../report/filters';
import type { Bottleneck, Report, SolutionOption } from '../report/types';

/** Report rank order when every bottleneck has one, otherwise most costly first. */
export function ordered(list: Bottleneck[]): Bottleneck[] {
  if (list.length && list.every((b) => b.rank !== undefined)) {
    return [...list].sort((a, b) => a.rank! - b.rank!);
  }
  return [...list].sort((a, b) => (b.annualCost ?? -1) - (a.annualCost ?? -1));
}

export function teamNames(b: Bottleneck, report: Report): string | undefined {
  const names = b.teamIds
    .map((id) => report.teams.find((t) => t.id === id)?.name)
    .filter((n): n is string => !!n);
  return names.length ? names.join(', ') : b.departmentsText;
}

export function sum(ns: (number | undefined)[]): number | undefined {
  const v = ns.filter((n): n is number => n !== undefined);
  return v.length ? v.reduce((a, n) => a + n, 0) : undefined;
}

/** Feasibility as a short badge: "High" / "Medium" / "Low", or the report's own words. */
export function feasibilityBadge(text: string | undefined): { label: string; tone: BadgeTone } | undefined {
  if (!text) return undefined;
  const level = feasibilityLevel(text);
  if (level === 'High') return { label: 'High', tone: 'green' };
  if (level === 'Med') return { label: 'Medium', tone: 'amber' };
  if (level === 'Low') return { label: 'Low', tone: 'red' };
  return undefined;
}

// ---------- Alerts ----------

export interface Alert {
  key: string;
  title: string;
  body: string;
  tone: 'danger' | 'warn' | 'primary' | 'muted';
  evidence?: string;
  bottleneckId?: string;
}

const MAX_ALERTS = 4;

/** A few short callouts, each built only from data the report has. */
export function buildAlerts(report: Report, list: Bottleneck[], totalCost: number | undefined): Alert[] {
  const out: Alert[] = [];
  const net = report.engine?.network;

  if (net?.spof) {
    out.push({
      key: 'spof',
      title: 'One person carries most handoffs',
      body: `One person handles ${net.spof.cross_dept_share_pct}% of handoffs between teams. If they are away, work stalls.`,
      tone: 'danger',
      evidence: net.spof.evidence,
    });
  }

  const costly = list.filter((b) => b.annualCost !== undefined).sort((a, b) => b.annualCost! - a.annualCost!)[0];
  if (costly) {
    const share = totalCost ? Math.round((costly.annualCost! / totalCost) * 100) : undefined;
    out.push({
      key: 'cost',
      title: 'Most costly bottleneck',
      body: `${costly.name} costs ${formatMoney(costly.annualCost, true)} a year${share !== undefined && list.length > 1 ? `, ${share}% of the total` : ''}.`,
      tone: 'primary',
      bottleneckId: costly.options.length ? costly.id : undefined,
    });
  }

  const blocked = report.engine?.actions.filter((a) => a.route === 'PROCESS_REDESIGN_FIRST') ?? [];
  if (blocked.length) {
    out.push({
      key: 'blocked',
      title: `${blocked.length} not ready for AI`,
      body: `${names(blocked.map((a) => a.workflow))} ${blocked.length === 1 ? 'needs' : 'need'} the process fixed before any AI tool will help.`,
      tone: 'danger',
    });
  } else {
    const low = list.filter((b) => feasibilityLevel(b.feasibility) === 'Low');
    if (low.length) {
      out.push({
        key: 'low',
        title: `${low.length} hard to fix`,
        body: `${names(low.map((b) => b.name))} ${low.length === 1 ? 'has' : 'have'} low feasibility.`,
        tone: 'warn',
      });
    }
  }

  const none = list.filter((b) => !b.options.length);
  if (none.length && list.length) {
    out.push({
      key: 'none',
      title: `${none.length} without solutions`,
      body: `The report gives no solution options for ${names(none.map((b) => b.name))}.`,
      tone: 'warn',
    });
  }

  if (net?.communication_leaks) {
    const l = net.communication_leaks;
    out.push({
      key: 'leaks',
      title: 'Emails going unanswered',
      body: `${l.dropped_threads} email threads were dropped (${l.drop_rate_pct}% of email activity).`,
      tone: 'warn',
      evidence: l.evidence,
    });
  }

  if (report.notes.length) {
    out.push({
      key: 'notes',
      title: 'Report note',
      body: report.notes[0] + (report.notes.length > 1 ? ` (+${report.notes.length - 1} more on the Report page)` : ''),
      tone: 'muted',
    });
  }

  return out.slice(0, MAX_ALERTS);
}

function names(list: string[]): string {
  if (list.length <= 2) return list.join(' and ');
  return `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
}

// ---------- Engine heat map ----------

export const DIM_KEYS: (keyof McdaDimensions)[] = [
  'readiness',
  'repeatability',
  'error_tolerance',
  'accuracy',
  'decoupling',
  'low_judgment',
];

export const DIM_LABELS: Record<keyof McdaDimensions, string> = {
  readiness: 'Inputs ready',
  repeatability: 'Repeatable',
  error_tolerance: 'Error tolerance',
  accuracy: 'Accuracy',
  decoupling: 'Independent',
  low_judgment: 'Low judgment',
};

/** Which dimension each engine veto reason points at (see routeWorkflow in src/engine/solutions.ts). */
const VETO_DIM: { match: string; dim: keyof McdaDimensions; plain: string }[] = [
  { match: 'Data Readiness Veto', dim: 'readiness', plain: 'inputs often arrive incomplete' },
  { match: 'Decoupling Veto', dim: 'decoupling', plain: 'too tied to other work' },
  { match: 'Error Tolerance Veto', dim: 'error_tolerance', plain: 'mistakes too costly to automate fully' },
  { match: 'Human Judgment Veto', dim: 'low_judgment', plain: 'needs human judgment' },
];

export const ROUTE: Record<Route, { label: string; tone: BadgeTone }> = {
  AUTOMATE_H1_H2: { label: 'Automate', tone: 'green' },
  AUGMENT_COPILOT_H3_H4: { label: 'AI helper + review', tone: 'teal' },
  HUMAN_ONLY_H5: { label: 'Keep human-led', tone: 'amber' },
  PROCESS_REDESIGN_FIRST: { label: 'Fix process first', tone: 'red' },
  INSUFFICIENT_DATA: { label: 'Not enough data', tone: 'muted' },
};

export interface EngineHeatRow {
  workflow: string;
  bottleneckId?: string;
  score: number | null;
  route: Route;
  cells: { key: keyof McdaDimensions; value: number | null; vetoed: boolean }[];
  /** Plain-words reasons for vetoed cells. */
  blocked: string[];
}

export function engineHeatRows(actions: Action[], list: Bottleneck[]): EngineHeatRow[] {
  return actions.map((a) => {
    const vetoed = new Set<keyof McdaDimensions>();
    const blocked: string[] = [];
    for (const reason of a.veto_reasons) {
      const hit = VETO_DIM.find((v) => reason.includes(v.match));
      if (hit) {
        vetoed.add(hit.dim);
        blocked.push(hit.plain);
      }
    }
    return {
      workflow: a.workflow,
      bottleneckId: list.find((b) => b.name === a.workflow && b.options.length)?.id,
      score: a.score,
      route: a.route,
      cells: DIM_KEYS.map((k) => ({ key: k, value: a.dimensions[k], vetoed: vetoed.has(k) })),
      blocked,
    };
  });
}

// ---------- Report-text heat map (PDF / Markdown reports) ----------

export type Level = 'good' | 'mid' | 'bad';

export interface TextCell {
  text?: string;
  level?: Level;
}

export interface TextHeatRow {
  bottleneckId: string;
  name: string;
  option?: string;
  cells: TextCell[];
}

export const TEXT_COLUMNS = ['Feasibility', 'Effort', 'Risk', 'Payback'];

/** Earliest of low / medium / high in the text, as a level. */
function lowMedHigh(text: string | undefined): 'low' | 'med' | 'high' | undefined {
  if (!text) return undefined;
  const m = /\b(low|med(?:ium)?|moderate|high)\b/i.exec(text);
  if (!m) return undefined;
  const w = m[1].toLowerCase();
  return w === 'low' ? 'low' : w === 'high' ? 'high' : 'med';
}

const WORD = { low: 'Low', med: 'Medium', high: 'High' } as const;

/** Higher is better (feasibility). */
function upCell(text: string | undefined): TextCell {
  const l = lowMedHigh(text);
  if (!l) return { text };
  return { text: WORD[l], level: l === 'high' ? 'good' : l === 'med' ? 'mid' : 'bad' };
}

/** Lower is better (effort, risk). */
function downCell(text: string | undefined): TextCell {
  const l = lowMedHigh(text);
  if (!l) return { text };
  return { text: WORD[l], level: l === 'low' ? 'good' : l === 'med' ? 'mid' : 'bad' };
}

/** Payback in months: up to 6 good, up to 18 mixed, longer is a concern. */
function paybackCell(text: string | undefined): TextCell {
  if (!text) return {};
  if (/immediate/i.test(text)) return { text, level: 'good' };
  const m = /(\d+(?:\.\d+)?)\s*(?:[-–]\s*\d+(?:\.\d+)?\s*)?(week|wk|month|mo|year|yr)/i.exec(text);
  if (!m) return { text };
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const months = unit.startsWith('w') ? n / 4.3 : unit.startsWith('y') ? n * 12 : n;
  return { text, level: months <= 6 ? 'good' : months <= 18 ? 'mid' : 'bad' };
}

/** One row per bottleneck, using its recommended (or first) option. Empty when nothing can be rated. */
export function textHeatRows(list: Bottleneck[]): TextHeatRow[] {
  const rows = list.map((b) => {
    const opt: SolutionOption | undefined = b.options.find((o) => o.recommended) ?? b.options[0];
    return {
      bottleneckId: b.id,
      name: b.name,
      option: opt ? `${opt.letter}. ${opt.name}` : undefined,
      cells: [upCell(b.feasibility), downCell(opt?.effort), downCell(opt?.governanceRisk), paybackCell(opt?.payback)],
    };
  });
  return rows.some((r) => r.cells.some((c) => c.level)) ? rows : [];
}
