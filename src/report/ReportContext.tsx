import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearSavedReport,
  type HistoryEntry,
  loadHistory,
  loadSavedReport,
  reportId,
  reportLabel,
  saveHistory,
  saveReport,
} from './reportStore';
import { rememberReportPdf } from './exportReport';
import type { Report } from './types';

interface ReportContextValue {
  report: Report | null;
  /** False until the saved report (if any) has been checked. */
  loaded: boolean;
  setReport: (report: Report) => void;
  clearReport: () => void;
  /** Recently loaded reports, newest first (the top bar's switcher). */
  history: HistoryEntry[];
  /** Makes an earlier report the current one again. */
  switchReport: (id: string) => Promise<void>;
  /** Deletes one audit from the history; if it is the loaded one, the report is cleared too. */
  removeReport: (id: string) => void;
  /** Goes up each time the user removes a report, so what was said about it can be erased too. */
  removals: number;
}

const ReportContext = createContext<ReportContextValue | null>(null);

export function ReportProvider({ children }: { children: React.ReactNode }) {
  const [report, setReportState] = useState<Report | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [removals, setRemovals] = useState(0);

  useEffect(() => {
    Promise.all([loadSavedReport(), loadHistory()]).then(([r, h]) => {
      setReportState((current) => current ?? r);
      // Reports loaded before the history existed join it here.
      if (r && !h.some((e) => e.id === reportId(r))) {
        h = [{ id: reportId(r), label: reportLabel(r), loadedAt: r.importedAt || new Date().toISOString(), report: r }, ...h];
      }
      setHistory(h);
      setLoaded(true);
    });
  }, []);

  const value = useMemo<ReportContextValue>(() => {
    const remember = (r: Report) => {
      const id = reportId(r);
      const entry: HistoryEntry = { id, label: reportLabel(r), loadedAt: new Date().toISOString(), report: r };
      setHistory((h) => {
        const next = [entry, ...h.filter((e) => e.id !== id)];
        saveHistory(next);
        return next;
      });
    };
    return {
      report,
      loaded,
      history,
      removals,
      setReport: (r) => {
        setReportState(r);
        saveReport(r);
        remember(r);
      },
      clearReport: () => {
        if (report) {
          const id = reportId(report);
          setHistory((h) => {
            const next = h.filter((e) => e.id !== id);
            saveHistory(next);
            return next;
          });
        }
        setReportState(null);
        clearSavedReport();
        setRemovals((n) => n + 1);
      },
      removeReport: (id) => {
        setRemovals((n) => n + 1);
        if (report && reportId(report) === id) {
          setReportState(null);
          clearSavedReport();
        }
        setHistory((h) => {
          const next = h.filter((e) => e.id !== id);
          saveHistory(next);
          return next;
        });
      },
      switchReport: async (id) => {
        const entry = history.find((e) => e.id === id);
        if (!entry || (report && reportId(report) === id)) return;
        // Only one PDF is kept, so the PDF view shows one made from the report.
        await rememberReportPdf(entry.report);
        setReportState(entry.report);
        saveReport(entry.report);
        remember(entry.report);
      },
    };
  }, [report, loaded, history, removals]);

  return <ReportContext.Provider value={value}>{children}</ReportContext.Provider>;
}

export function useReport(): ReportContextValue {
  const ctx = useContext(ReportContext);
  if (!ctx) throw new Error('useReport must be used inside <ReportProvider>');
  return ctx;
}
