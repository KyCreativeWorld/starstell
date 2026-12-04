/**
 * Writes a loaded report as Markdown in the Workflow Efficiency Consulting
 * Report layout (the sections and tables parseReport reads), so an exported
 * report, as Markdown or as a PDF made from it, can be uploaded back in.
 */
import type { Bottleneck, Report, SolutionOption } from './types';

const cell = (s: string | number | undefined) =>
  s === undefined || s === '' ? '—' : String(s).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
const num = (n: number | undefined, digits = 2) =>
  n === undefined ? undefined : n.toLocaleString('en-US', { maximumFractionDigits: digits });
const money = (n: number | undefined) =>
  n === undefined ? undefined : `$${Math.round(n).toLocaleString('en-US')}`;

function table(header: string[], rows: (string | number | undefined)[][]): string {
  return [
    `| ${header.map(cell).join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${header.map((_, i) => cell(r[i])).join(' | ')} |`),
  ].join('\n');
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

export function reportToMarkdown(report: Report): string {
  const teamName = new Map(report.teams.map((t) => [t.id, t.name]));
  const out: string[] = [];
  const title = report.title ?? 'Workflow Efficiency Consulting Report';
  out.push(`# ${title}${report.client && !title.includes(report.client) ? `: ${report.client}` : ''}`);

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

  if (report.executiveSummary || report.decisionRequested) {
    out.push('## Executive summary');
    if (report.executiveSummary) out.push(report.executiveSummary);
    if (report.decisionRequested) out.push(`Decision requested: ${report.decisionRequested}`);
  }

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
  return `${out.join('\n\n')}\n`;
}
