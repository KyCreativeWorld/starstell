/**
 * Built-in checks for the Evaluation page: small, fixed sample inputs run
 * through the app's own readers and writers, so anyone can confirm on their
 * device that the parts an audit depends on still work. Nothing here calls the
 * AI or saves anything.
 */
import { dateOfValue } from './demo/dates';
import { fitToBudget } from './demo/trimToBudget';
import type { ReadFile } from './readAuditFiles';
import { citedRecords } from './runInfo';
import { markdownToReportBlocks } from '../report/markdown/markdown';
import { parseBlocks } from '../report/parseReport';
import { PdfDocument } from '../report/pdf/pdfDocument';
import { extractLayout } from '../report/pdf/pdfLayout';
import { buildBlocks } from '../report/pdf/pdfStructure';
import { markdownToPdf } from '../report/pdf/writePdf';
import { reportToMarkdown } from '../report/reportMarkdown';
import { keepsFacts } from './simplify';
import type { Report } from '../report/types';

export interface CheckResult {
  name: string;
  /** What it checks, in plain words. */
  about: string;
  passed: boolean;
  detail: string;
}

const SAMPLE_MD = `# Workflow Efficiency Consulting Report: Sample Co

## Report details
| Field | Entry |
|---|---|
| Client | Sample Co |
| Departments in scope | Sales, Support |

## Executive summary
Two bottlenecks cost about $60,000 a year.

## Time impact by department
| Department | Headcount | Employees affected | Hours lost per week | % of time |
|---|---|---|---|---|
| Sales | 10 | 8 | 12 | 3% |
| Support | 6 | 6 | 9 | 4% |

## All bottlenecks measured
| Rank | Bottleneck | Department(s) | Hours per employee per week | Employees affected | Total hours per week | Annual cost | % of lost time | Feasibility |
|---|---|---|---|---|---|---|---|---|
| 1 | Manual data entry | Sales | 1.5 | 8 | 12 | $36,000 | 57% | High |
| 2 | Ticket hand-offs | Support | 1.5 | 6 | 9 | $24,000 | 43% | Medium |
| Total | | | | 14 | 21 | $60,000 | 100% | |

## Bottleneck 1: Manual data entry
Reps retype orders into the CRM.

### Root causes
- No integration between the order form and the CRM

### Solution options
| Criterion | Option A: Form integration | Option B: Checklist |
|---|---|---|
| Type | AI | Process |
| Upfront cost | $5,000 | $0 |
| Annual savings | $30,000 | $8,000 |

### Recommendation
We recommend Option A.

## Bottleneck 2: Ticket hand-offs
Tickets wait between teams.

### Recommendation
We recommend Option A.
`;

const summary = (r: Report) =>
  `${r.bottlenecks.length} bottlenecks, ${r.teams.length} teams, $${(r.totals.annualCost ?? r.bottlenecks.reduce((s, b) => s + (b.annualCost ?? 0), 0)).toLocaleString('en-US')}`;

async function run(name: string, about: string, fn: () => Promise<string> | string): Promise<CheckResult> {
  try {
    return { name, about, passed: true, detail: await fn() };
  } catch (e) {
    return { name, about, passed: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

function expect(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

/** Runs every check; each result says what passed or what went wrong. */
export async function runSelfChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  results.push(
    await run('Reading dates', 'Dates written in common formats are read as the right day.', () => {
      const cases: [string, string][] = [
        ['2026-03-04T09:15:00Z', '2026-03-04'],
        ['03/04/2026', '2026-03-04'],
        ['March 4, 2026 9:15 AM', '2026-03-04'],
        ['20260304T091500Z', '2026-03-04'],
      ];
      for (const [input, want] of cases) {
        const got = dateOfValue(input);
        expect(got === want, `"${input}" read as ${got ?? 'no date'}, expected ${want}.`);
      }
      return `${cases.length} formats read correctly.`;
    }),
  );

  let parsed: Report | undefined;
  results.push(
    await run('Reading a Markdown report', 'A report in the Starstell layout is read into teams, bottlenecks and costs.', () => {
      parsed = parseBlocks(markdownToReportBlocks(SAMPLE_MD), 'sample.md');
      expect(parsed.bottlenecks.length === 2, `Found ${parsed.bottlenecks.length} bottlenecks, expected 2.`);
      expect(parsed.teams.length === 2, `Found ${parsed.teams.length} teams, expected 2.`);
      return summary(parsed);
    }),
  );

  results.push(
    await run('Report export and re-import', 'A report written out as Markdown reads back the same.', () => {
      expect(!!parsed, 'Skipped: the sample report could not be read.');
      const again = parseBlocks(markdownToReportBlocks(reportToMarkdown(parsed!)), 'sample-again.md');
      expect(summary(again) === summary(parsed!), `Read back as ${summary(again)}, expected ${summary(parsed!)}.`);
      return 'Read back unchanged.';
    }),
  );

  results.push(
    await run(
      'Simplified rewrites keep the facts',
      'A plain-language rewrite is only used if it keeps every number, ID and key phrase.',
      () => {
        const original = 'Bench time averaged 12.5 h per week (F3:R12), so we recommend Option A.';
        const cases: [string, boolean][] = [
          ['People waited 12.5 hours a week between projects (F3:R12), so we recommend Option A.', true],
          ['People waited 13 hours a week between projects (F3:R12), so we recommend Option A.', false],
          ['People waited 12.5 hours a week between projects, so we recommend Option A.', false],
          ['People waited 12.5 hours a week between projects (F3:R12), so Option A is best.', false],
          ['People waited 12.5 hours a week, about 2 days, between projects (F3:R12), so we recommend Option A.', false],
        ];
        for (const [rewrite, want] of cases) {
          expect(keepsFacts(original, rewrite) === want, `"${rewrite}" was ${want ? 'refused' : 'accepted'}.`);
        }
        return `${cases.length} rewrites judged correctly.`;
      },
    ),
  );

  results.push(
    await run('PDF export and re-import', 'A report saved as a PDF by the app reads back the same.', () => {
      expect(!!parsed, 'Skipped: the sample report could not be read.');
      const pdf = markdownToPdf(reportToMarkdown(parsed!), { title: 'Sample Co' });
      const back = parseBlocks(buildBlocks(extractLayout(new PdfDocument(pdf))), 'sample.pdf');
      expect(summary(back) === summary(parsed!), `Read back as ${summary(back)}, expected ${summary(parsed!)}.`);
      return `PDF of ${Math.round(pdf.length / 1024)} KB read back unchanged.`;
    }),
  );

  const file = (id: string, path: string, rows: string[]): ReadFile => ({
    id,
    path,
    kind: 'csv',
    header: 'date,activity',
    columns: ['date', 'activity'],
    separator: ',',
    records: rows.map((r, i) => {
      const [date, activity] = r.split(',');
      return { handle: `${id}:R${i + 1}`, text: r, cells: { date, activity } };
    }),
  });

  results.push(
    await run('Trimming large data', 'When data is over the demo limit, the newest days are kept.', async () => {
      const rows = Array.from({ length: 60 }, (_, i) => {
        const day = String((i % 20) + 1).padStart(2, '0');
        return `2026-03-${day},${'meeting notes and follow-up '.repeat(4)}${i}`;
      });
      const fit = await fitToBudget({ files: [file('F1', 'calendar.csv', rows)], skipped: [] }, 600);
      expect(fit.ok, fit.ok ? '' : `Couldn't fit the data: ${fit.reason}`);
      if (!fit.ok) return '';
      expect(!!fit.trim, 'The data was not trimmed, but it is over the limit.');
      expect(fit.trim!.keptTo === '2026-03-20', `Kept up to ${fit.trim!.keptTo}, expected the newest day, 2026-03-20.`);
      expect(fit.trim!.droppedRecords > 0, 'Nothing was left out.');
      return `Kept ${fit.trim!.keptFrom} to ${fit.trim!.keptTo}; left out ${fit.trim!.droppedRecords} older rows.`;
    }),
  );

  results.push(
    await run('Saving cited evidence', 'Records a report cites are found and saved; others are not.', () => {
      const f = file('F2', 'tickets.csv', ['2026-03-01,opened', '2026-03-02,waiting', '2026-03-03,closed']);
      const saved = citedRecords([f], 'Tickets wait a day between teams (F2:R2), see also F9:R1.');
      const keys = Object.keys(saved);
      expect(keys.length === 1 && keys[0] === 'F2:R2', `Saved ${keys.join(', ') || 'nothing'}, expected only F2:R2.`);
      return 'Saved the one cited record; skipped an ID with no file.';
    }),
  );

  return results;
}
