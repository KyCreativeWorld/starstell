/** Approve / Defer choices on solutions, saved on the device per report. */
import { useCallback, useEffect, useState } from 'react';
import { storage } from '../storage';
import type { Report } from '../report/types';

export type Decision = 'approved' | 'deferred';
type Decisions = Record<string, Decision>;

const STORAGE_KEY = 'starstell.solutionDecisions.v1';

/** Identifies a report across app restarts. */
export function reportKey(report: Report): string {
  return `${report.fileName}|${report.importedAt}`;
}

async function readAll(): Promise<Record<string, Decisions>> {
  try {
    const raw = await storage.get(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Decisions>) : {};
  } catch {
    return {};
  }
}

export function useSolutionDecisions(report: Report | null | undefined) {
  const key = report ? reportKey(report) : undefined;
  const [state, setState] = useState<{ key?: string; decisions: Decisions }>({ decisions: {} });

  useEffect(() => {
    if (!key) return;
    let live = true;
    readAll().then((all) => {
      if (live) setState({ key, decisions: all[key] ?? {} });
    });
    return () => {
      live = false;
    };
  }, [key]);

  const decisions = state.key === key ? state.decisions : {};

  const setDecision = useCallback(
    (solution: string, decision: Decision | null) => {
      if (!key) return;
      setState((prev) => {
        const cur = prev.key === key ? { ...prev.decisions } : {};
        if (decision) cur[solution] = decision;
        else delete cur[solution];
        return { key, decisions: cur };
      });
      // Write through: re-read so other reports' choices are kept.
      readAll().then((all) => {
        const cur = { ...(all[key] ?? {}) };
        if (decision) cur[solution] = decision;
        else delete cur[solution];
        if (Object.keys(cur).length) all[key] = cur;
        else delete all[key];
        return storage.set(STORAGE_KEY, JSON.stringify(all));
      });
    },
    [key],
  );

  return { decisions, setDecision };
}
