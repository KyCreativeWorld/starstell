/**
 * Writes a loaded report as Markdown (and, through writePdf, as the exported PDF).
 *
 * It is written for a finance leader reading quickly, in three parts:
 * 1. A one-page brief: the bottom line, the decision needed, where the money
 *    goes and what we recommend.
 * 2. The issues in detail, one short section each, in plain language, with
 *    only the recommended fix.
 * 3. An appendix with the full figures in the Workflow Efficiency Consulting
 *    Report layout (the tables and "Bottleneck N" sections parseReport reads),
 *    so an exported report, as Markdown or as a PDF, can be uploaded back in.
 *
 * Tables in parts 1 and 2 must not use the words "bottleneck", "department",
 * "field" or "assumption" in their headers: the parser finds the appendix
 * tables by those words, and would pick up the brief's tables instead.
 */
import { formatMoney } from './format';
import type { Bottleneck, Report, SolutionOption } from './types';

const PAGE_BREAK = '<!-- pagebreak -->';
/** Issues listed by name in the brief's cost table; the rest are summed in one row. */
const BRIEF_ISSUES = 5;
/** A full-time week, to put hours in terms of people. */
const FULL_TIME_HOURS = 40;

const cell = (s: string | number | undefined) =>
  s === undefined || s === '' ? '—' : String(s).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
const num = (n: number | undefined, digits = 2) =>
  n === undefined ? undefined : n.toLocaleString('en-US', { maximumFractionDigits: digits });
const money = (n: number | undefined) =>
  n === undefined ? undefined : `$${Math.round(n).toLocaleString('en-US')}`;
/** "$1.2M", "$480K", "$9,500". */
const short = (n: number | undefined) => formatMoney(n, true);
const pct = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim();
const plural = (n: number, one: string, many: string) => `${num(n, 0)} ${n === 1 ? one : many}`;

function table(header: string[], rows: (string | number | undefined)[][]): string {
  return [
    `| ${header.map(cell).join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${header.map((_, i) => cell(r[i])).join(' | ')} |`),
  ].join('\n');
}

/**
 * A single dollar amount written as text ("$12,000", "$12K", "$1.2M a year").
 * Ranges and anything else give undefined, so totals are only shown when
 * every part of them is a plain figure.
 */
function singleAmount(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = /^\s*~?\s*\$\s*([\d,]+(?:\.\d+)?)\s*(k|m|thousand|million)?\b\s*(?:\/\s*(?:yr|year)|a year|per year|annually)?\s*$/i.exec(s);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(/,/g, ''));
  const sfx = (m[2] ?? '').toLowerCase();
  return n * (sfx === 'k' || sfx === 'thousand' ? 1e3 : sfx === 'm' || sfx === 'million' ? 1e6 : 1);
}

/** The option criteria in the template's order, with the labels the parser knows. */
const OPTION_ROWS: [keyof SolutionOption, string][] = [
  ['type', 'Type'],
  ['howItSolves', 'How it solves the problem'],
  ['vendors', 'Vendors / programs'],
  ['upfrontCost', 'Upfront cost'],
  ['ongoingCost', 'Ongoing cost (per year)'],
  ['implementationTime', 'Implementation time'],
  ['effort', 'Effort / disruption'],
  ['hoursSaved', 'Hours saved per week'],
  ['annualSavings', 'Annual savings'],
  ['payback', 'Payback'],
  ['governanceRisk', 'Governance risk'],
  ['risks', 'Risks / dependencies'],
];

function optionsTable(options: SolutionOption[]): string {
  // Every criterion any option has, in the order first seen.
  const labels: string[] = [];
  for (const o of options) {
    const rows = o.rows.length
      ? o.rows
      : OPTION_ROWS.filter(([k]) => o[k]).map(([k, label]) => ({ label, value: String(o[k]) }));
    for (const r of rows) if (!labels.includes(r.label)) labels.push(r.label);
  }
  const valueOf = (o: SolutionOption, label: string) => {
    const row = o.rows.find((r) => r.label === label);
    if (row) return row.value;
    const field = OPTION_ROWS.find(([, l]) => l === label)?.[0];
    return field ? (o[field] as string | undefined) : undefined;
  };
  return table(
    ['Criterion', ...options.map((o) => `Option ${o.letter}: ${o.name}`)],
    labels.map((label) => [label, ...options.map((o) => valueOf(o, label))]),
  );
}

function recommendationText(b: Bottleneck): string | undefined {
  if (b.recommendation) return b.recommendation;
  const main = b.options.filter((o) => o.recommended);
  if (!main.length) return undefined;
  const also = b.options.filter((o) => o.alsoSuggested);
  return (
    `We recommend ${main.map((o) => `Option ${o.letter} (${o.name})`).join(' and ')}.` +
    (also.length ? ` ${also.map((o) => `Option ${o.letter} (${o.name})`).join(' and ')} could follow as a second phase.` : '')
  );
}

/** One option's money facts as a sentence: "$6K upfront, then $2K a year. Saves $210K a year; pays back in 1 month." */
function fixFacts(o: SolutionOption): string | undefined {
  const parts = [
    o.upfrontCost ? `${oneLine(o.upfrontCost)} upfront` : undefined,
    o.ongoingCost ? `${oneLine(o.ongoingCost)} a year to run` : undefined,
    o.annualSavings ? `saves ${oneLine(o.annualSavings)} a year` : undefined,
    o.payback ? `pays back in ${oneLine(o.payback)}` : undefined,
    o.implementationTime ? `takes ${oneLine(o.implementationTime)} to set up` : undefined,
  ].filter(Boolean);
  if (!parts.length) return undefined;
  const s = parts.join('; ');
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

// ---------------------------------------------------------------------------
// Part 1: the brief
// ---------------------------------------------------------------------------

function brief(report: Report, issues: Bottleneck[], teamsOf: (b: Bottleneck) => string): string[] {
  const out: string[] = [];
  const costed = issues.filter((b) => b.annualCost !== undefined);
  const totalCost = report.totals.annualCost ?? (costed.length ? costed.reduce((s, b) => s + b.annualCost!, 0) : undefined);
  const totalHours =
    report.totals.hoursPerWeek ??
    (issues.some((b) => b.totalHours !== undefined) ? issues.reduce((s, b) => s + (b.totalHours ?? 0), 0) : undefined);
  const top = costed[0];

  const fixes = issues.flatMap((b) => b.options.filter((o) => o.recommended).map((o) => ({ b, o })));
  const savings = fixes.map(({ o }) => singleAmount(o.annualSavings));
  const upfront = fixes.map(({ o }) => singleAmount(o.upfrontCost));
  const allSavings = fixes.length && savings.every((n) => n !== undefined) ? savings.reduce((s, n) => s! + n!, 0) : undefined;
  const allUpfront = fixes.length && upfront.every((n) => n !== undefined) ? upfront.reduce((s, n) => s! + n!, 0) : undefined;
  const running = fixes.map(({ o }) => (o.ongoingCost ? singleAmount(o.ongoingCost) : 0));
  const allRunning = fixes.length && running.every((n) => n !== undefined) ? running.reduce((s, n) => s! + n!, 0) : undefined;

  // The key numbers are a list, so the executive summary stays the section's first paragraph
  // (the parser reads it back from there).
  out.push('## The bottom line');
  const keys: string[] = [];
  if (totalCost !== undefined) {
    keys.push(`**${short(totalCost)} a year** is spent on slow, repeated or unnecessary work.`);
  }
  if (totalHours !== undefined) {
    const people = totalHours / FULL_TIME_HOURS;
    keys.push(
      `**${num(Math.round(totalHours), 0)} staff hours a week** are lost` +
        (people >= 1 ? `, about the time of ${plural(Math.round(people), 'full-time employee', 'full-time employees')}` : '') +
        (report.totals.employees ? `, spread across ${plural(report.totals.employees, 'employee', 'employees')}.` : '.'),
    );
  }
  if (top && totalCost) {
    keys.push(`The biggest single issue is **${oneLine(top.name)}**: ${short(top.annualCost)} a year (${pct(top.annualCost!, totalCost)} of the total).`);
  }
  if (allSavings !== undefined) {
    // Savings are before running costs, so both are stated.
    const costs = [
      allUpfront !== undefined ? `**${short(allUpfront)}** upfront` : undefined,
      allRunning ? `${short(allRunning)} a year to run` : undefined,
    ].filter(Boolean);
    keys.push(`The recommended fixes would save about **${short(allSavings)} a year**${costs.length ? `, for ${costs.join(' and ')}` : ''}.`);
  }
  if (report.estimateBasis) {
    keys.push(`These figures are estimates scaled up from a sample. ${oneLine(report.estimateBasis)}`);
  }
  if (!keys.length) keys.push('This report has no cost figures yet. The issues found are listed below.');
  out.push(keys.map((k) => `- ${k}`).join('\n'));
  if (report.executiveSummary) out.push(oneLine(report.executiveSummary));
  if (report.decisionRequested) out.push(`**Decision needed:** ${oneLine(report.decisionRequested)}`);

  // Where the money goes: the largest issues, the rest in one row, and the total.
  if (issues.length) {
    out.push('## Where the money goes');
    const shown = issues.slice(0, BRIEF_ISSUES);
    const rest = issues.slice(BRIEF_ISSUES);
    if (costed.length && totalCost) {
      const restCost = rest.reduce((s, b) => s + (b.annualCost ?? 0), 0);
      out.push(
        table(
          ['Issue', 'Teams', 'Cost per year', 'Share of total'],
          [
            ...shown.map((b) => [
              oneLine(b.name),
              teamsOf(b),
              short(b.annualCost),
              b.annualCost !== undefined ? pct(b.annualCost, totalCost) : undefined,
            ]),
            ...(rest.length ? [[`${plural(rest.length, 'other issue', 'other issues')}`, '', short(restCost), pct(restCost, totalCost)]] : []),
            ['Total', '', short(totalCost), '100%'],
          ],
        ),
      );
    } else {
      out.push(
        table(
          ['Issue', 'Teams', 'Staff hours per week'],
          [
            ...shown.map((b) => [oneLine(b.name), teamsOf(b), num(b.totalHours, 0)]),
            ...(rest.length ? [[`${plural(rest.length, 'other issue', 'other issues')}`, '', num(rest.reduce((s, b) => s + (b.totalHours ?? 0), 0), 0)]] : []),
            ...(totalHours !== undefined ? [['Total', '', num(totalHours, 0)]] : []),
          ],
        ),
      );
    }
  }

  if (fixes.length) {
    out.push(
      '## What we recommend',
      table(
        ['Issue', 'Fix', 'Upfront cost', 'Yearly cost to run', 'Yearly savings', 'Pays back in'],
        fixes.map(({ b, o }) => [
          oneLine(b.name),
          oneLine(o.name),
          o.upfrontCost && oneLine(o.upfrontCost),
          o.ongoingCost && oneLine(o.ongoingCost),
          o.annualSavings && oneLine(o.annualSavings),
          o.payback && oneLine(o.payback),
        ]),
      ),
    );
  }

  const basis = [
    report.engagementPeriod ? `Data covers ${oneLine(report.engagementPeriod)}.` : undefined,
    report.totals.employees ? `${plural(report.totals.employees, 'employee', 'employees')} in scope.` : undefined,
    'Each issue is explained on the following pages. Full figures, assumptions and every option considered are in the appendix.',
  ].filter(Boolean);
  out.push('## How we know', basis.join(' '));
  return out;
}

// ---------------------------------------------------------------------------
// Part 2: the issues in detail
// ---------------------------------------------------------------------------

function issueSection(b: Bottleneck, teams: string, totalCost: number | undefined): string[] {
  const out: string[] = [`## ${oneLine(b.name)}`];
  if (b.summary) out.push(oneLine(b.summary));

  const facts = [
    b.annualCost !== undefined
      ? `Costs about **${short(b.annualCost)} a year**${totalCost ? ` (${pct(b.annualCost, totalCost)} of the total)` : ''}.`
      : undefined,
    b.totalHours !== undefined
      ? `Takes **${num(Math.round(b.totalHours), 0)} staff hours a week**` +
        (b.employees ? ` across ${plural(b.employees, 'employee', 'employees')}` : '') +
        (b.hoursPerEmployee !== undefined ? ` (${num(b.hoursPerEmployee, 1)} ${b.hoursPerEmployee === 1 ? 'hour' : 'hours'} each).` : '.')
      : undefined,
    teams ? `Teams: ${teams}.` : undefined,
  ].filter((f): f is string => !!f);
  if (facts.length) out.push(facts.map((f) => `- ${f}`).join('\n'));

  if (b.whatHappensToday) out.push(`**What happens today.** ${oneLine(b.whatHappensToday)}`);
  if (b.rootCauses.length) {
    out.push('**Why it happens.**', b.rootCauses.slice(0, 3).map((r) => `- ${oneLine(r)}`).join('\n'));
  }

  const main = b.options.filter((o) => o.recommended);
  const rec = b.recommendation;
  if (main.length || rec) {
    out.push(`**What we recommend.**${rec ? ` ${oneLine(rec)}` : ''}`);
    const lines = main.map((o) => {
      const facts = fixFacts(o);
      return `- **${oneLine(o.name)}** (option ${o.letter})${facts ? `: ${facts}` : ''}`;
    });
    if (lines.length) out.push(lines.join('\n'));
  }
  const others = b.options.filter((o) => !o.recommended);
  if (others.length && main.length) {
    out.push(`Also considered: ${others.map((o) => oneLine(o.name)).join('; ')}. The appendix compares them.`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Part 3: the appendix (the layout parseReport reads back)
// ---------------------------------------------------------------------------

function appendix(report: Report, teamName: Map<string, string>): string[] {
  const out: string[] = [
    PAGE_BREAK,
    '# Appendix: detailed figures',
    'The full figures behind this report, including every option considered for each issue. ' +
      'Starstell reads these tables when this file is uploaded again.',
  ];

  out.push(
    '## Report details',
    table(
      ['Field', 'Entry'],
      [
        ['Client', report.client],
        ['Report title', report.title],
        ['Report date', report.reportDate],
        ['Prepared by', report.preparedBy],
        ['Prepared for', report.preparedFor],
        ['Engagement period', report.engagementPeriod],
        ['Departments in scope', report.teams.filter((t) => t.name !== 'Unassigned').map((t) => t.name).join(', ')],
      ].filter((r) => r[1]),
    ),
  );

  if (report.assumptions.length) {
    out.push('## Assumptions', table(['Assumption', 'Value'], report.assumptions.map((a) => [a.label, a.value])));
  }

  const teams = report.teams.filter((t) => t.name !== 'Unassigned');
  if (teams.length) {
    out.push(
      '## Time impact by department',
      table(
        ['Department', 'Headcount', 'Employees affected', 'Hours lost per week', '% of time'],
        teams.map((t) => [t.name, num(t.headcount, 0), num(t.employeesAffected, 0), num(t.hoursLost), t.pctTime]),
      ),
    );
  }

  out.push(
    '## All bottlenecks measured',
    table(
      ['Rank', 'Bottleneck', 'Department(s)', 'Hours per employee per week', 'Employees affected', 'Total hours per week', 'Annual cost', '% of lost time', 'Feasibility'],
      [
        ...report.bottlenecks.map((b, i) => [
          b.rank ?? i + 1,
          b.name,
          b.departmentsText ?? b.teamIds.map((id) => teamName.get(id)).filter((n) => n && n !== 'Unassigned').join(', '),
          num(b.hoursPerEmployee),
          num(b.employees, 0),
          num(b.totalHours),
          money(b.annualCost),
          b.pctLostTime,
          b.feasibility,
        ]),
        ['Total', '', '', '', num(report.totals.employees, 0), num(report.totals.hoursPerWeek), money(report.totals.annualCost), '', ''],
      ],
    ),
  );

  report.bottlenecks.forEach((b, i) => {
    out.push(`## Bottleneck ${b.rank ?? i + 1}: ${b.name}`);
    if (b.summary) out.push(b.summary);
    if (b.whatHappensToday) out.push('### What happens today', b.whatHappensToday);
    if (b.impact.length) out.push('### Impact', table(['Metric', 'Value'], b.impact.map((r) => [r.label, r.value])));
    if (b.rootCauses.length) out.push('### Root causes', b.rootCauses.map((r) => `- ${r.replace(/\s*\n\s*/g, ' ')}`).join('\n'));
    if (b.options.length) out.push('### Solution options', optionsTable(b.options));
    const rec = recommendationText(b);
    if (rec) out.push('### Recommendation', rec);
  });

  if (report.notes.length) out.push('## Notes', report.notes.map((n) => `- ${n}`).join('\n'));
  return out;
}

export function reportToMarkdown(report: Report): string {
  const teamName = new Map(report.teams.map((t) => [t.id, t.name]));
  const teamsOf = (b: Bottleneck) =>
    oneLine(b.departmentsText ?? b.teamIds.map((id) => teamName.get(id)).filter((n) => n && n !== 'Unassigned').join(', '));
  // Most costly first; issues without a cost keep their report order after those with one.
  const issues = report.bottlenecks
    .map((b, i) => ({ b, i }))
    .sort((x, y) => (y.b.annualCost ?? -1) - (x.b.annualCost ?? -1) || x.i - y.i)
    .map(({ b }) => b);
  const costed = issues.filter((b) => b.annualCost !== undefined);
  const totalCost = report.totals.annualCost ?? (costed.length ? costed.reduce((s, b) => s + b.annualCost!, 0) : undefined);

  const out: string[] = [];
  const title = report.title ?? 'Workflow Efficiency Consulting Report';
  out.push(`# ${title}${report.client && !title.includes(report.client) ? `: ${report.client}` : ''}`);
  const byline = [
    report.reportDate,
    report.preparedFor ? `Prepared for ${report.preparedFor}` : undefined,
    report.preparedBy ? `Prepared by ${report.preparedBy}` : undefined,
  ].filter(Boolean);
  if (byline.length) out.push(`*${byline.join(' · ')}*`);

  out.push(...brief(report, issues, teamsOf));

  if (issues.length) {
    out.push(PAGE_BREAK, '# The issues in detail');
    for (const b of issues) out.push(...issueSection(b, teamsOf(b), totalCost));
  }

  out.push(...appendix(report, teamName));
  return `${out.join('\n\n')}\n`;
}
