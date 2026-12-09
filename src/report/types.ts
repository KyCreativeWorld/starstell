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
  /** Team-level time use from a full audit (Steps 1 and 4), for the Timelines tab. */
  timelines?: TeamTimelines;
}

/** One task type's share of a team's time (Step 4's hours by task type). */
export interface AllocationShare {
  /** Step 3 task category, or "unclassified" / "unbooked". */
  category: string;
  hours: number;
  /** Share of the team's capacity (or of its logged hours, see TeamTimelines.shareOf), 0–1. */
  share: number;
}

/** One team's time use. People are only ever counted, never listed. */
export interface TeamTimeline {
  /** The team's name as written in the data. */
  name: string;
  people: number;
  /** Share of the team with a calendar event in each time slot (0–1), averaged over the workdays covered. */
  calendarLoad?: number[];
  allocation?: AllocationShare[];
  /** Step 4 flagged the allocation as low confidence (unclassified hours over 20%). */
  lowConfidence?: boolean;
}

/**
 * Team-level time use computed after a full audit: how each team's hours split
 * by task type (Step 4) and when in the day its calendar is busy (Step 1's
 * scheduled layer). Teams smaller than `minTeamSize` are left out.
 */
export interface TeamTimelines {
  /** The time-of-day slots: minutes after midnight, and the slot length. */
  dayStart: number;
  dayEnd: number;
  slotMinutes: number;
  /** Weekdays the calendar data covers. */
  workdays: number;
  window?: { from: string; to: string };
  minTeamSize: number;
  /** Teams left out for being smaller than minTeamSize. */
  hiddenTeams: number;
  /** "capacity" when Step 4 gave shares of capacity, "logged" when only hours were available. */
  shareOf: 'capacity' | 'logged';
  company?: { people: number; calendarLoad?: number[] };
  teams: TeamTimeline[];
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
  /** Run with the "Simplified report" setting: the AI checked its writing for a non-expert reader. */
  simplified?: boolean;
  startedAt: string;
  finishedAt: string;
  model?: string;
  steps: { phase: number; step: number; title: string; status: 'done' | 'skipped' | 'failed' | 'not run'; detail?: string }[];
  /** The files the audit read. */
  files: { id: string; path: string; kind: string; records: number }[];
  /** Only the records the report cites, so their evidence opens after a reload. */
  records: Record<string, CitedRecord>;
}
