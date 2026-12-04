/** Where a report cites evidence IDs, for the Evidence and Evaluation pages. */
import { EVIDENCE_ID } from '../evidence/EvidenceContext';
import type { Report } from '../report/types';

export interface Passage {
  /** Where in the report, e.g. "Manual data entry · Impact". */
  where: string;
  text: string;
}

/** Every piece of report text, labeled with where it is. */
export function reportPassages(report: Report): Passage[] {
  const out: Passage[] = [];
  const add = (where: string, text: string | undefined) => {
    if (text?.trim()) out.push({ where, text: text.trim() });
  };
  add('Executive summary', report.executiveSummary);
  add('Decision requested', report.decisionRequested);
  for (const b of report.bottlenecks) {
    add(`${b.name} · Summary`, b.summary);
    add(`${b.name} · What happens today`, b.whatHappensToday);
    for (const r of b.impact) add(`${b.name} · ${r.label}`, r.value);
    for (const c of b.rootCauses) add(`${b.name} · Root cause`, c);
    for (const o of b.options) for (const r of o.rows) add(`${b.name} · Option ${o.letter}: ${r.label}`, r.value);
    add(`${b.name} · Recommendation`, b.recommendation);
  }
  for (const n of report.notes) add('Note', n);
  return out;
}

/** Sentences that cite evidence, with the IDs they cite. */
export function citedExcerpts(report: Report): (Passage & { ids: string[] })[] {
  const out: (Passage & { ids: string[] })[] = [];
  for (const p of reportPassages(report)) {
    // Split into sentences without lookbehind (older Safari): on ". " / "; " boundaries.
    const sentences = p.text.split(/(?:[.;!?]\s+)/);
    for (const s of sentences) {
      const ids = [...s.matchAll(EVIDENCE_ID)].map((m) => m[0]);
      if (ids.length) out.push({ where: p.where, text: s.trim(), ids: [...new Set(ids)] });
    }
  }
  return out;
}

/** Every distinct evidence ID cited in the report text. */
export function citedIds(report: Report): string[] {
  const ids = new Set<string>();
  for (const p of reportPassages(report)) for (const m of p.text.matchAll(EVIDENCE_ID)) ids.add(m[0]);
  return [...ids];
}
