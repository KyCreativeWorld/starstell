/** Structured data read from a Workflow Efficiency Consulting Report PDF, or computed by the Starstell engine. */
import type { EngineResult } from '../engine/types';

export interface LabeledValue {
  label: string;
  value: string;
}

export interface SolutionOption {
  /** "A", "B", "C" … */
  letter: string;
  name: string;
  type?: string;
  howItSolves?: string;
  vendors?: string;
  upfrontCost?: string;
  ongoingCost?: string;
  implementationTime?: string;
  effort?: string;
  hoursSaved?: string;
  annualSavings?: string;
  payback?: string;
  governanceRisk?: string;
  risks?: string;
  /** Every criterion row, in the report's order (includes the fields above). */
  rows: LabeledValue[];
  /** Named in the report's main recommendation. */
  recommended: boolean;
  /** Mentioned later as an add-on / phase 2, but not the main pick. */
  alsoSuggested: boolean;
}

export interface Bottleneck {
  id: string;
  rank?: number;
  name: string;
  /** Team ids this bottleneck affects. */
  teamIds: string[];
  /** Raw "Department(s)" / "Roles / departments affected" text. */
  departmentsText?: string;
  hoursPerEmployee?: number;
  employees?: number;
  totalHours?: number;
  annualCost?: number;
  pctLostTime?: string;
  feasibility?: string;
  /** Opening sentence of the bottleneck section. */
  summary?: string;
  whatHappensToday?: string;
  impact: LabeledValue[];
  rootCauses: string[];
  options: SolutionOption[];
  recommendation?: string;
}

export interface Team {
  id: string;
  name: string;
  headcount?: number;
  employeesAffected?: number;
  hoursLost?: number;
  pctTime?: string;
  bottleneckIds: string[];
}

export interface Report {
  /** Bump when the shape changes so stale saved reports are re-imported. */
  version: 1;
  fileName: string;
  importedAt: string;
  client?: string;
  title?: string;
  reportDate?: string;
  preparedBy?: string;
  preparedFor?: string;
  engagementPeriod?: string;
  executiveSummary?: string;
  decisionRequested?: string;
  /**
   * Set when the report's figures are estimates scaled up from a sample (the
   * demo audit): the report's own "Estimate basis: …" sentence. The app then
   * labels its numbers as estimates.
   */
  estimateBasis?: string;
  assumptions: LabeledValue[];
  teams: Team[];
  bottlenecks: Bottleneck[];
  totals: {
    hoursPerWeek?: number;
    annualCost?: number;
    employees?: number;
  };
  /** Things the reader should know, e.g. data that couldn't be matched. */
  notes: string[];
  /** Set when the report was computed by the on-device engine (src/engine), not read from a PDF. */
  engine?: EngineResult;
  /** Set when the report came from an audit run in this app (full, demo or engine). */
  audit?: AuditRunInfo;
}

/** A saved file record an audit's report cites (e.g. "F3:R12"). */
export interface CitedRecord {
  file: string;
  /** csv, ics, pdf, text or json. */
  kind: string;
  text: string;
  cells?: Record<string, string>;
}

/** How an audit run went, saved with its report for the Audit pages. */
export interface AuditRunInfo {
  kind: 'full' | 'demo' | 'engine';
  name: string;
  startedAt: string;
  finishedAt: string;
  model?: string;
  steps: { phase: number; step: number; title: string; status: 'done' | 'skipped' | 'failed' | 'not run'; detail?: string }[];
  /** The files the audit read. */
  files: { id: string; path: string; kind: string; records: number }[];
  /** Only the records the report cites, so their evidence opens after a reload. */
  records: Record<string, CitedRecord>;
}
