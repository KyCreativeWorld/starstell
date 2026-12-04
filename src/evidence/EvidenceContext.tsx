/**
 * Evidence lookup and the evidence pop-up.
 *
 * Two kinds of evidence IDs appear in reports and chat:
 *   E-1a2b3c4d5e6f  a record from the on-device engine (kept with the report)
 *   F3:R12          a record from a file the AI audit read (file 3, row 12),
 *                   known for the files read in this session
 *
 * `useEvidence().open(id)` shows a record in a centered pop-up. Unknown IDs
 * open the pop-up too, saying the record isn't available, so a click never
 * does nothing.
 */
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useReport } from '../report/ReportContext';
import type { ReadFile } from '../audit/readAuditFiles';
import { EvidenceModal } from './EvidenceModal';

export interface EvidenceRecord {
  id: string;
  title: string;
  /** Where it came from, e.g. "Starstell engine" or "AI audit · data file". */
  source: string;
  /** The file it came from, when known. */
  file?: string;
  /** Label/value pairs: engine metrics, or a row's columns. */
  fields: { label: string; value: string }[];
  /** The raw record text, when there is one. */
  content?: string;
  /** Source event IDs an engine record is built from (may be a sample). */
  refs?: string[];
  /** How many source events in all, when more than `refs` lists. */
  refCount?: number;
}

/** Matches either kind of evidence ID in text. */
export const EVIDENCE_ID = /\b(E-[0-9a-f]{12}|F\d+:[RJEBL]\d+)\b/gi;

interface EvidenceContextValue {
  lookup: (id: string) => EvidenceRecord | null;
  open: (id: string) => void;
  /** Makes the records of files an audit just read findable by handle. */
  registerFiles: (files: ReadFile[]) => void;
}

const EvidenceContext = createContext<EvidenceContextValue | null>(null);

const KIND_LABEL: Record<ReadFile['kind'], string> = {
  csv: 'table row',
  ics: 'calendar event',
  pdf: 'PDF text block',
  text: 'text line',
  json: 'JSON record',
};

const show = (v: unknown): string =>
  v === null || v === undefined ? 'Not available' : typeof v === 'object' ? JSON.stringify(v) : String(v);

export function EvidenceProvider({ children }: { children: React.ReactNode }) {
  const { report } = useReport();
  const [files, setFiles] = useState(() => new Map<string, ReadFile>());
  const [openId, setOpenId] = useState<string | null>(null);

  const lookup = useCallback(
    (raw: string): EvidenceRecord | null => {
      const id = raw.trim();
      const engine = report?.engine?.evidence;
      const e = engine?.[id] ?? (engine ? Object.values(engine).find((x) => x.id.toLowerCase() === id.toLowerCase()) : undefined);
      if (e) {
        const count = typeof e.metrics.event_count === 'number' ? e.metrics.event_count : e.event_ids.length;
        return {
          id: e.id,
          title: e.title || 'Evidence record',
          source: 'Starstell engine',
          fields: Object.entries(e.metrics)
            .filter(([k]) => k !== 'event_count')
            .map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: show(v) })),
          refs: e.event_ids,
          refCount: count,
        };
      }
      const m = /^(F\d+):([RJEBL])(\d+)$/i.exec(id);
      const file = m ? files.get(m[1].toUpperCase()) : undefined;
      const rec = file?.records.find((r) => r.handle.toUpperCase() === id.toUpperCase());
      if (file && rec) {
        return {
          id: rec.handle,
          title: `${file.path.split('/').pop() ?? file.path}, ${KIND_LABEL[file.kind]} ${m![3]}`,
          source: 'AI audit · data file',
          file: file.path,
          fields: rec.cells ? Object.entries(rec.cells).map(([label, value]) => ({ label, value: value || '—' })) : [],
          content: rec.cells ? undefined : rec.text,
        };
      }
      // Records the loaded report's audit cited, saved with the report.
      const saved = m ? report?.audit?.records[id.toUpperCase()] : undefined;
      if (m && saved) {
        const kind = saved.kind as ReadFile['kind'];
        return {
          id: id.toUpperCase(),
          title: `${saved.file.split('/').pop() ?? saved.file}, ${KIND_LABEL[kind] ?? 'record'} ${m[3]}`,
          source: report?.audit?.kind === 'demo' ? 'Demo audit · data file' : 'AI audit · data file',
          file: saved.file,
          fields: saved.cells ? Object.entries(saved.cells).map(([label, value]) => ({ label, value: value || '—' })) : [],
          content: saved.cells ? undefined : saved.text,
        };
      }
      return null;
    },
    [report, files],
  );

  const value = useMemo<EvidenceContextValue>(
    () => ({
      lookup,
      open: setOpenId,
      registerFiles: (list) => setFiles(new Map(list.map((f) => [f.id.toUpperCase(), f]))),
    }),
    [lookup],
  );

  return (
    <EvidenceContext.Provider value={value}>
      {children}
      <EvidenceModal id={openId} record={openId ? lookup(openId) : null} onClose={() => setOpenId(null)} />
    </EvidenceContext.Provider>
  );
}

export function useEvidence(): EvidenceContextValue {
  const ctx = useContext(EvidenceContext);
  if (!ctx) throw new Error('useEvidence must be used inside <EvidenceProvider>');
  return ctx;
}
