/**
 * Loads and validates a normalized company export. Strict on purpose: a bad
 * row stops the run with a message instead of quietly skewing the numbers.
 * Event text is kept but never used in the numbers and never leaves the device.
 */
import { parseCsv } from './csv';
import { sha256Hex } from './sha256';
import {
  type CatalogOption,
  type Coverage,
  type EngineEvent,
  EngineInputError,
  type IdentityReview,
  type LicenseRow,
  type LoadedCompany,
  type Policy,
  type RelatedObject,
  type StaffMember,
  STAGES,
  type WorkflowPolicy,
} from './types';

/** The files of one normalized company export, by file name. */
export type CompanyFiles = Partial<
  Record<'policy.json' | 'employees.csv' | 'events.jsonl' | 'events.csv' | 'identities.csv' | 'licenses.csv' | 'catalog.json', string>
>;

const COVERAGE = new Set<Coverage>(['complete', 'partial', 'unknown', 'disconnected']);

const fail = (message: string): never => {
  throw new EngineInputError(message);
};

/** Epoch seconds, or ISO 8601 with a time zone offset, as epoch milliseconds. */
export function parseTimestamp(value: unknown): number {
  const text = String(value ?? '').trim();
  if (/^\d{10}(\.\d+)?$/.test(text)) return Math.round(parseFloat(text) * 1000);
  const iso = text.replace(/^(\d{4}-\d{2}-\d{2})[ T]/, '$1T');
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) fail(`Timestamp needs a timezone offset: ${text}`);
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) fail(`Unreadable timestamp: ${text}`);
  return ms;
}

/** A finite number within [lo, hi], or an input error naming the field. */
export function validateNumber(value: unknown, name: string, lo = 0, hi = Infinity): number {
  const v = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(v) || v < lo || v > hi) fail(`${name} must be between ${lo} and ${hi} (got ${String(value)})`);
  return v;
}

/** Null for missing or empty values, otherwise the converted value. */
function maybe<T>(value: unknown, convert: (v: unknown) => T): T | null {
  return value === null || value === undefined || value === '' ? null : convert(value);
}

export function parseBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  return fail(`Invalid boolean: ${String(value)}`);
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = zoneFormatters.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
    } catch {
      return fail(`Unknown time zone: ${timeZone}`);
    }
    zoneFormatters.set(timeZone, f);
  }
  return f;
}

export function assertTimeZone(timeZone: string): void {
  zoneFormatter(timeZone);
}

/** The calendar date ("YYYY-MM-DD") and weekday (0 = Monday … 6 = Sunday) of an instant in a time zone. */
export function localDay(ms: number, timeZone: string): { date: string; weekday: number } {
  const parts = zoneFormatter(timeZone).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  return { date: `${get('year')}-${get('month')}-${get('day')}`, weekday };
}

/** JSON with sorted keys, so identical rows hash the same. */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(', ')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as object).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}: ${canonicalJson((v as Record<string, unknown>)[k])}`).join(', ')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Edit-distance similarity in [0, 1]. */
function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      // Insert/delete distance: a substitution counts as one of each.
      prev[j] = a[i - 1] === b[j - 1] ? diag : Math.min(prev[j] + 1, prev[j - 1] + 1);
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / (a.length + b.length);
}

/** The best of plain and word-order-insensitive similarity. */
function wRatio(a: string, b: string): number {
  const sortTokens = (s: string) => s.split(/\s+/).filter(Boolean).sort().join(' ');
  return Math.max(ratio(a, b), ratio(sortTokens(a), sortTokens(b)));
}

/**
 * Matches an event's actor to an employee: alias table, then canonical ID, then a
 * source prefix like "sl_", then fuzzy matching on names (≥ 0.95 merges,
 * 0.75–0.95 goes to a review list instead of being silently merged).
 */
function resolveActor(
  source: string,
  actor: string,
  staff: Record<string, StaffMember>,
  aliases: Map<string, string>,
  review: IdentityReview[],
): [string | null, string] {
  if (!actor) return [null, 'empty'];
  const exact = aliases.get(`${source}\u0000${actor}`);
  if (exact) return [exact, 'exact_alias'];
  if (staff[actor]) return [actor, 'canonical'];
  const cleaned = actor.trim().replace(/^[a-z]{2,4}[_-]/i, '');
  if (staff[cleaned]) return [cleaned, 'auto_probabilistic'];

  const norm = cleaned.toLowerCase().split('@')[0].replace(/\./g, ' ').replace(/_/g, ' ').trim();
  if (norm.length < 3) return [null, 'unresolved'];
  let best: string | null = null;
  let bestScore = 0;
  for (const [id, info] of Object.entries(staff)) {
    const candidates = [id.toLowerCase()];
    const dn = info.display_name.toLowerCase();
    if (dn) {
      candidates.push(dn);
      const parts = dn.split(/\s+/);
      if (parts.length >= 2) candidates.push(`${parts[0][0]}${parts[parts.length - 1]}`, `${parts[0]} ${parts[parts.length - 1]}`);
    }
    const score = Math.max(...candidates.map((c) => wRatio(norm, c)));
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  if (best && bestScore >= 0.95) return [best, 'auto_probabilistic'];
  if (best && bestScore >= 0.75) {
    review.push({
      source,
      raw_actor: actor,
      candidate_employee_id: best,
      match_probability: Math.round(bestScore * 1000) / 1000,
      status: 'pending_admin_review',
    });
    return [null, 'borderline_review'];
  }
  return [null, 'unresolved'];
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return fail(`${name} is not valid JSON.`);
  }
}

function readPolicy(raw: unknown): Policy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('policy.json must be a JSON object.');
  const policy = raw as Policy & Record<string, unknown>;
  if (typeof policy.company !== 'string' || !policy.company.trim()) fail('policy.json needs a "company" name.');
  if (typeof policy.timezone !== 'string') fail('policy.json needs a "timezone", e.g. "America/Los_Angeles".');
  const start = parseTimestamp(policy.observation_start);
  const end = parseTimestamp(policy.observation_end);
  if (end <= start) fail('observation_end must follow observation_start.');
  assertTimeZone(policy.timezone);

  for (const name of ['source_coverage', 'usage_coverage'] as const) {
    for (const status of Object.values(policy[name] ?? {})) {
      if (!COVERAGE.has(status)) fail(`Unknown coverage status in ${name}: ${String(status)}`);
    }
  }
  const limits: [keyof Policy, number][] = [
    ['discount_rate', 1],
    ['wage_burden', 10],
    ['budget_annual_usd', Infinity],
    ['budget_upfront_usd', Infinity],
  ];
  for (const [key, upper] of limits) {
    if (key in policy) (policy as unknown as Record<string, number>)[key] = validateNumber(policy[key], key, 0, upper);
  }

  const workflows = policy.workflows;
  if (!workflows || typeof workflows !== 'object' || Array.isArray(workflows) || !Object.keys(workflows).length) {
    fail('policy.json needs a "workflows" object with at least one workflow.');
  }
  for (const [name, cfg] of Object.entries(workflows) as [string, WorkflowPolicy][]) {
    for (const k of ['start', 'end', 'owner', 'stage'] as const) {
      if (typeof cfg[k] !== 'string' || !cfg[k]) fail(`${name}: set stage, start, end and owner.`);
    }
    if (!(STAGES as readonly string[]).includes(cfg.stage) || cfg.start === cfg.end) {
      fail(`${name}: invalid stage or equal start/end. Stages: ${STAGES.join(', ')}.`);
    }
    for (const k of ['error_tolerance', 'accuracy', 'decoupling', 'low_judgment'] as const) {
      cfg[k] = maybe(cfg[k], (v) => validateNumber(v, k, 0, 10));
    }
    cfg.stakeholder_desire = maybe(cfg.stakeholder_desire, (v) => validateNumber(v, 'desire', 0, 5));
    for (const k of ['annual_cases', 'minutes_per_case', 'base_hourly_usd'] as const) {
      cfg[k] = maybe(cfg[k], (v) => validateNumber(v, k));
    }
    if (cfg.required_artifact) {
      const a = cfg.required_artifact;
      if (!a.activity || !a.source) fail(`${name}: required artifact must have an activity and a source.`);
      a.sla_hours = validateNumber(a.sla_hours, 'sla_hours', 0.01, 8760);
    }
  }
  return policy;
}

function readCatalog(raw: unknown): CatalogOption[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return fail('catalog.json must be a JSON array of options.');
  return raw as CatalogOption[];
}

/** Validates a normalized company export and returns its events, sorted by time. */
export function loadCompany(files: CompanyFiles): LoadedCompany {
  const missing = (['policy.json', 'employees.csv'] as const).filter((n) => files[n] === undefined);
  const eventFiles = (['events.jsonl', 'events.csv'] as const).filter((n) => files[n] !== undefined);
  if (missing.length || eventFiles.length !== 1) {
    fail(`Expected policy.json, employees.csv and exactly one events.jsonl or events.csv.${missing.length ? ` Missing: ${missing.join(', ')}.` : ''}`);
  }
  const policy = readPolicy(parseJson(files['policy.json']!, 'policy.json'));
  const start = parseTimestamp(policy.observation_start);
  const end = parseTimestamp(policy.observation_end);

  const staff: Record<string, StaffMember> = {};
  for (const row of parseCsv(files['employees.csv']!)) {
    const employee = (row.employee_id ?? '').trim();
    const team = (row.team ?? '').trim();
    if (!employee || !team || staff[employee]) fail('Employees need unique, nonempty IDs and teams.');
    const zone = (row.timezone || policy.timezone).trim();
    assertTimeZone(zone);
    staff[employee] = {
      team,
      timezone: zone,
      display_name: (row.display_name || employee).trim(),
      role: (row.role || `${team} Member`).trim(),
    };
  }

  const aliases = new Map<string, string>();
  for (const row of files['identities.csv'] ? parseCsv(files['identities.csv']) : []) {
    const source = (row.source ?? '').trim().toLowerCase();
    const actor = (row.actor ?? '').trim();
    const emp = (row.employee_id ?? '').trim();
    const key = `${source}\u0000${actor}`;
    if (!source || !actor || !staff[emp] || (aliases.has(key) && aliases.get(key) !== emp)) {
      fail('Identity map contains an unknown employee or conflicting/empty alias.');
    }
    if (staff[actor] && emp !== actor) fail('Alias conflicts with canonical employee ID.');
    aliases.set(key, emp);
  }

  const rawRows: Record<string, unknown>[] = [];
  if (files['events.jsonl'] !== undefined) {
    files['events.jsonl'].split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      try {
        rawRows.push(JSON.parse(line.replace(/^﻿/, '')));
      } catch {
        fail(`events.jsonl line ${i + 1} is not valid JSON.`);
      }
    });
  } else {
    rawRows.push(...parseCsv(files['events.csv']!));
  }

  const seen = new Map<string, string>();
  const caseWorkflow = new Map<string, string>();
  const events: EngineEvent[] = [];
  let duplicates = 0;
  let outsideWindow = 0;
  let unresolved = 0;
  const linkage: Record<string, number> = {};
  const review: IdentityReview[] = [];

  for (const row of rawRows) {
    const at = parseTimestamp(row.timestamp);
    if (!(start <= at && at < end)) {
      outsideWindow++;
      continue;
    }
    const source = String(row.source ?? '').trim().toLowerCase();
    const key = String(row.source_event_id ?? '').trim();
    const activity = String(row.activity ?? '').trim();
    if (!source || !key || !activity) fail('Events require source, source_event_id and activity.');
    const version = sha256Hex(canonicalJson(row));
    const seenKey = `${source}\u0000${key}`;
    if (seen.has(seenKey)) {
      if (seen.get(seenKey) !== version) fail(`Conflicting rows share (${source}, ${key}).`);
      duplicates++;
      continue;
    }
    seen.set(seenKey, version);

    const actor = String(row.actor ?? '').trim();
    const [person, method] = resolveActor(source, actor, staff, aliases, review);
    linkage[method] = (linkage[method] ?? 0) + 1;
    if (actor && person === null) unresolved++;

    const caseId = String(row.case_id ?? '').trim();
    const workflow = String(row.workflow ?? '').trim();
    if (!!caseId !== !!workflow) fail('Set both case_id and workflow for case-linked events.');
    if (caseId) {
      const known = caseWorkflow.get(caseId);
      if (known === undefined) caseWorkflow.set(caseId, workflow);
      else if (known !== workflow) fail(`case_id ${caseId} must be globally unique to a workflow.`);
    }

    let objects: unknown = row.related_objects ?? [];
    if (typeof objects === 'string') objects = objects.trim() ? parseJson(objects, 'related_objects') : [];
    if (
      !Array.isArray(objects) ||
      objects.some((x) => !x || typeof x !== 'object' || !['id', 'type', 'qualifier'].every((k) => typeof x[k] === 'string' && x[k].trim()))
    ) {
      fail('related_objects needs an array of {id,type,qualifier} strings.');
    }

    const outcome = String(row.outcome ?? '').trim().toLowerCase();
    if (outcome !== '' && outcome !== 'verified' && outcome !== 'failed') fail(`outcome must be blank, verified, or failed (got ${outcome}).`);

    events.push({
      id: `${source}-${sha256Hex(key).slice(0, 18)}-${version.slice(0, 14)}`,
      source,
      sourceKey: key,
      at,
      employee: person,
      team: person ? staff[person].team : null,
      case: caseId,
      workflow,
      activity,
      text: String(row.text ?? ''),
      objects: objects as RelatedObject[],
      active: maybe(row.active_minutes, (v) => validateNumber(v, 'active_minutes')),
      ready: maybe(row.input_ready, parseBool),
      booked: maybe(row.booked_at, parseTimestamp),
      duration: maybe(row.meeting_minutes, (v) => validateNumber(v, 'meeting_minutes', 0, 1440)),
      participants: maybe(row.participants, (v) => validateNumber(v, 'participants')),
      tool: String(row.tool ?? '').trim(),
      skill: String(row.skill ?? '').trim(),
      outcome: outcome as EngineEvent['outcome'],
    });
  }
  if (!events.length) fail('No valid events inside the requested observation window.');
  events.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    policy,
    staff,
    events,
    licenses: files['licenses.csv'] ? (parseCsv(files['licenses.csv']) as unknown as LicenseRow[]) : [],
    catalog: files['catalog.json'] ? readCatalog(parseJson(files['catalog.json'], 'catalog.json')) : [],
    diagnostics: {
      events: events.length,
      employees: Object.keys(staff).length,
      duplicates,
      outside_window: outsideWindow,
      unresolved_actors: unresolved,
      linkage_methods: linkage,
      borderline_identity_reviews: review.slice(0, 25),
    },
  };
}
