/**
 * The run summary saved with an audit's report: its steps, the files it read,
 * and the file records the report cites. Only cited records are kept (on the
 * device, with the report), so evidence chips still open after a reload
 * without storing the rest of the raw data.
 */
import type { ReadFile, ReadResult } from './readAuditFiles';
import type { AuditRunInfo, CitedRecord } from '../report/types';

/** File-record handles, e.g. F3:R12. */
const HANDLE = /\b(F\d+):([RJEBL])(\d+)\b/gi;

const MAX_RECORDS = 400;
const MAX_TEXT = 1500;

/** The handles cited anywhere in `texts`, in first-seen order. */
export function citedHandles(...texts: string[]): string[] {
  const seen = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(HANDLE)) seen.add(m[0].toUpperCase());
  return [...seen];
}

/** Records for the handles cited in `texts`, looked up in the files the audit read. */
export function citedRecords(files: ReadFile[], ...texts: string[]): Record<string, CitedRecord> {
  const byId = new Map(files.map((f) => [f.id.toUpperCase(), f]));
  const out: Record<string, CitedRecord> = {};
  for (const handle of citedHandles(...texts).slice(0, MAX_RECORDS)) {
    const file = byId.get(handle.split(':')[0]);
    const rec = file?.records.find((r) => r.handle.toUpperCase() === handle);
    if (!file || !rec) continue;
    out[handle] = {
      file: file.path,
      kind: file.kind,
      text: rec.text.length > MAX_TEXT ? `${rec.text.slice(0, MAX_TEXT)}…` : rec.text,
      cells: rec.cells,
    };
  }
  return out;
}

export function buildRunInfo(opts: {
  kind: AuditRunInfo['kind'];
  name: string;
  startedAt: Date;
  model?: string;
  steps: AuditRunInfo['steps'];
  data?: ReadResult;
  /** Text the report and results are made of, searched for cited handles. */
  citedIn?: string[];
}): AuditRunInfo {
  const files = opts.data?.files ?? [];
  return {
    kind: opts.kind,
    name: opts.name,
    startedAt: opts.startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    model: opts.model,
    steps: opts.steps,
    files: files.map((f) => ({ id: f.id, path: f.path, kind: f.kind, records: f.records.length })),
    records: citedRecords(files, ...(opts.citedIn ?? [])),
  };
}
