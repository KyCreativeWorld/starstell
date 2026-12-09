/**
 * Runs the audit one step at a time, without stopping:
 *
 *   Phase 1: Step 1 → Step 3 → Step 2      (save Phase 1)
 *   Phase 2: Step 4 → Step 5 → Step 6      (save Phase 2)
 *   Phase 3: Step 7 → Step 8               (save Phase 3)
 *   Phase 4: Step 9                        (save Phase 4)
 *   Phase 5: Step 10                       (save Phase 5)
 *
 * Every model call is a new prompt (no conversation carries over), and calls
 * run one at a time. A step uses as many prompts as its data needs: data is
 * split into batches that fit DATA_BUDGET, each batch goes in its own prompt,
 * and the code merges the replies. A reply cut off at the length limit is
 * retried as two smaller batches.
 *
 * Steps without a prompt file are skipped (see steps.ts). Real names and emails
 * found by Step 1 are replaced by person IDs before data is sent to later
 * prompts, and the identity mapping itself is never saved with the results.
 * (To let an audit resume, the app keeps every AI reply on this device until the
 * audit finishes or is discarded; see checkpoint.ts.)
 */
import type { DriveFile } from "../googleDrive.types";
import {
  type AuditRecord,
  fileBlock,
  type ReadFile,
  type ReadResult,
} from "../readAuditFiles";
import { AuditRunError, estimateTokens, type ModelClient, type ModelReply } from "./modelClient";
import {
  buildTimelines,
  guessLedger,
  guessTimeFields,
  LEDGERS,
  TIME_FIELD_NAMES,
  type FileRoles,
  type Ledger,
  type TimeFields,
} from "./timelines";
import { type ReadabilityStats, simplifyJson } from "../simplify";
import { compareTeams, readPersonValues, type TeamCoverage } from "./compareTeams";
import {
  phaseDocuments,
  PHASES,
  STEPS,
  type StepDef,
  stepPrompt,
  systemPrompt,
} from "./steps";

/** Estimated tokens of data per prompt. Small enough for most providers' models, with room for the brief and the reply. */
const DATA_BUDGET = 60_000;
/** Prompts of one step sent at the same time. Higher is faster, but more likely to hit a provider's rate limit. */
const PARALLEL_PROMPTS = 6;
/** Step 3: records shown to the AI per work-item group; the rest are counted in code. */
const GROUP_SHOW = [40, 20, 10, 5];
/** Step 3: how many prompts the task records may take before groups are shown in less detail. */
const TASK_PROMPT_TARGET = 12;
/** CSV/text records per group when records have no work-item key. */
const UNKEYED_CHUNK = 150;

type Json = Record<string, unknown>;

export interface StepStatus {
  step: number;
  phase: number;
  title: string;
  status: "done" | "skipped" | "failed" | "not run";
  reason?: string;
  prompts: number;
}

export interface PipelineResult {
  steps: StepStatus[];
  /** The readability check after each step, when the audit is simplified. */
  readability: ReadabilityStats[];
  /** Every file produced, across phases. */
  files: DriveFile[];
}

interface CallLog {
  step: number;
  part: string;
  attempt: number;
  stop_reason: string | null;
  model: string;
  input_tokens: number | null;
  output_tokens: number | null;
  valid_json: boolean;
}

interface Person {
  person_id: string;
  team_id: string | null;
  /** Real identifiers — internal only, never saved or sent after Step 1's identity prompt. */
  identifiers: string[];
}

interface Identity {
  people: Person[];
  /** Per file: which columns/properties identify people and work items. */
  fileFields: Map<
    string,
    { person: string[]; team: string | null; workItem: string[] }
  >;
  /** Record handle → person IDs it belongs to. */
  recordPeople: Map<string, string[]>;
  /** Per file: which ledger it is and which columns hold its times (for the code-built timelines). */
  roles: Map<string, FileRoles>;
  /** The person an identifier value belongs to. */
  personOf: (value: string) => string | undefined;
  /** Replaces whole identifier values with person IDs. */
  scrub: (text: string) => string;
  /** Also replaces any single word of an identifier with [name] (for the model's free text). */
  scrubWords: (text: string) => string;
}

interface Ctx {
  client: ModelClient;
  auditName: string;
  data: ReadResult;
  signal?: AbortSignal;
  progress: (message: string) => void;
  /** Saved form of each finished step's output. */
  outputs: Map<number, Json>;
  /** Working sections (named working_*) passed to later steps but never saved. */
  working: Map<number, Json>;
  /** What later AI steps read in place of a step's saved output (Step 1: per-person totals, not every timeline entry). */
  forLater: Map<number, Json>;
  /** Step 1's cleaned time entries per person, for hours by task type in Step 4. */
  reported: Map<string, { handle: string; hours: number; work_item?: string }[]>;
  /** Step 1's per-person totals. */
  summaries: Json[];
  identity: Identity | null;
  calls: CallLog[];
  /** Replies that weren't valid JSON even after a retry, kept for a human to read. */
  rawReplies: DriveFile[];
  /** Simplified report: check each step's writing for a non-expert reader. */
  simplified: boolean;
  readability: ReadabilityStats[];
}

export async function runAuditPipeline({
  client,
  auditName,
  data,
  signal,
  onProgress,
  onPhaseComplete,
  simplified = false,
}: {
  client: ModelClient;
  auditName: string;
  data: ReadResult;
  signal?: AbortSignal;
  /** After each step, the AI checks its writing and rewrites anything a non-expert couldn't follow (see simplify.ts). */
  simplified?: boolean;
  onProgress?: (message: string) => void;
  /** Called after each phase with that phase's files, e.g. to save them to Drive. */
  onPhaseComplete?: (phase: number, files: DriveFile[]) => Promise<void>;
}): Promise<PipelineResult> {
  if (!data.files.length)
    throw new AuditRunError("None of the files in this folder could be read.");
  const ctx: Ctx = {
    client,
    auditName,
    data,
    signal,
    progress: (m) => onProgress?.(m),
    outputs: new Map(),
    working: new Map(),
    forLater: new Map(),
    reported: new Map(),
    summaries: [],
    identity: null,
    calls: [],
    rawReplies: [],
    simplified,
    readability: [],
  };
  const statuses: StepStatus[] = STEPS.map((d) => ({
    step: d.step,
    phase: d.phase,
    title: d.title,
    status: "not run",
    prompts: 0,
  }));
  const allFiles: DriveFile[] = [];
  /** Each simplified step's checked output, used when its phase is saved. Later steps read the unchecked output, so their prompts don't depend on when a check finishes. */
  const checked = new Map<number, Promise<Json>>();
  /** Phases are saved one after another, in the background while the next phase runs. */
  let saving: Promise<void> = Promise.resolve();

  /** Waits for the phase's readability checks, then saves its outputs, unreadable replies and log. */
  const savePhase = async (phase: number, startedAt: Date) => {
    const phaseSteps = STEPS.filter((d) => d.phase === phase);
    const outputs = new Map<number, Json>();
    for (const d of phaseSteps) {
      if (!ctx.outputs.has(d.step)) continue;
      outputs.set(d.step, (await checked.get(d.step)) ?? ctx.outputs.get(d.step)!);
    }
    for (const st of statuses) if (st.phase === phase) st.prompts = ctx.calls.filter((c) => c.step === st.step).length;
    const failed = statuses.some((st) => st.phase === phase && st.status === "failed");
    if (!outputs.size && !failed) return;
    const stepNums = new Set(phaseSteps.map((d) => d.step));
    const files: DriveFile[] = [...outputs].map(([step, out]) => ({
      name: `phase_${phase}_step_${step}_output.json`,
      mimeType: "application/json",
      content: JSON.stringify(out, null, 2),
    }));
    files.push(...ctx.rawReplies.filter((f) => f.name.startsWith(`phase_${phase}_`)));
    files.push({
      name: `phase_${phase}_log.json`,
      mimeType: "application/json",
      content: JSON.stringify(
        {
          audit_name: auditName,
          phase,
          started_at: startedAt.toISOString(),
          finished_at: new Date().toISOString(),
          provider: client.provider.label,
          model: client.model,
          steps: statuses.filter((st) => st.phase === phase),
          prompts: ctx.calls.filter((c) => stepNums.has(c.step)),
          ...(ctx.simplified
            ? { readability_checks: ctx.readability.filter((r) => r.scope.startsWith(`Phase ${phase} ·`)) }
            : {}),
          ...(phase === 1 ? fileListForResults(data, ctx.identity) : {}),
        },
        null,
        2,
      ),
    });
    allFiles.push(...files);
    await onPhaseComplete?.(phase, files);
  };

  for (const phase of PHASES) {
    const phaseSteps = STEPS.filter((d) => d.phase === phase);
    const startedAt = new Date();
    let failure: unknown = null;

    for (const def of phaseSteps) {
      const status = statuses.find((s) => s.step === def.step)!;
      if (!stepPrompt(def)) {
        status.status = "skipped";
        status.reason = `No prompt yet (audit_process/phase_${def.phase}/step_${def.step}_prompt.txt).`;
        continue;
      }
      try {
        const output = await runStep(ctx, def);
        const { saved, working } = splitWorking(output);
        ctx.outputs.set(def.step, saved);
        ctx.working.set(def.step, working);
        if (ctx.simplified && !RECORD_LEVEL_STEPS.has(def.step)) {
          const check = checkReadability(ctx, def, saved);
          // Settled even when paused (the run itself reports the pause), so it never goes unhandled.
          check.catch(() => {});
          checked.set(def.step, check);
        }
        status.status = "done";
      } catch (e) {
        if (signal?.aborted) throw e;
        status.status = "failed";
        status.reason = e instanceof Error ? e.message : String(e);
        failure = e;
      }
      if (failure) break;
    }

    const save = saving.then(() => savePhase(phase, startedAt));
    saving = save;
    if (failure) {
      await save;
      throw failure instanceof AuditRunError
        ? failure
        : new AuditRunError(
            `Phase ${phase} stopped: ${String((failure as Error)?.message ?? failure)}`,
          );
    }
    save.catch(() => {});
  }
  ctx.progress(`Saving Phase ${PHASES[PHASES.length - 1]}…`);
  await saving;
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  return { steps: statuses, files: allFiles, readability: ctx.readability };
}

/**
 * Steps whose output is record-by-record data (each person's timeline, each task
 * record) that no reader sees as written: later steps summarize it. Checking every
 * entry's wording took more prompts than the step itself, so they are not checked.
 */
const RECORD_LEVEL_STEPS = new Set([1, 3]);

/**
 * Simplified report: the AI checks the step's own writing and rewrites what a
 * non-expert couldn't follow. Only prose changes, and only when the rewrite keeps
 * every number and ID; if the check itself fails, the step's output is kept as is.
 */
async function checkReadability(ctx: Ctx, def: StepDef, saved: Json): Promise<Json> {
  const scope = `Phase ${def.phase} · Step ${def.step}`;
  try {
    const { value, stats } = await simplifyJson(ctx.client, saved, {
      scope: `${scope}: ${def.title}`,
      label: scope,
      signal: ctx.signal,
      onProgress: ctx.progress,
      scrub: ctx.identity?.scrubWords,
      onReply: (reply, validJson) =>
        ctx.calls.push({
          step: def.step,
          part: "readability check",
          attempt: 0,
          stop_reason: reply.stopReason,
          model: reply.model,
          input_tokens: reply.usage.inputTokens,
          output_tokens: reply.usage.outputTokens,
          valid_json: validJson,
        }),
    });
    ctx.readability.push(stats);
    return value;
  } catch (e) {
    if (ctx.signal?.aborted) throw e;
    ctx.readability.push({ scope, checked: 0, rewritten: 0, refused: 0, unchecked: 0 });
    return saved;
  }
}

/** Sections named working_* go to later steps only; everything else is saved. */
function splitWorking(output: Json): { saved: Json; working: Json } {
  const saved: Json = {};
  const working: Json = {};
  for (const [k, v] of Object.entries(output))
    (k.startsWith("working_") ? working : saved)[k] = v;
  return { saved, working };
}

function runStep(ctx: Ctx, def: StepDef): Promise<Json> {
  switch (def.strategy) {
    case "timelines":
      return runTimelines(ctx, def);
    case "tasks":
      return runTasks(ctx, def);
    case "byTeam":
      return runByTeam(ctx, def);
    case "compare":
      return runCompare(ctx, def);
    default:
      return runOnOutputs(ctx, def);
  }
}

// ---------------------------------------------------------------------------
// Prompts and batching
// ---------------------------------------------------------------------------

const RETRY_NOTE =
  "PIPELINE NOTE: Your previous reply to this prompt was not a valid JSON object. Reply again with only the JSON object, nothing before or after it.";
const EMPTY_NOTE =
  "PIPELINE NOTE: Your previous reply to this prompt was empty. Reply with the JSON object this step asks for.";
const SHORTER_NOTE =
  "PIPELINE NOTE: Your previous reply to this prompt was too long and was cut off at the length limit. Reply again with a shorter JSON object: " +
  "keep every section, but list only the most important items in each (at most 15), keep each text field to two sentences, " +
  "and keep narrative_summary under 250 words. Spend less time thinking before you answer.";

/** Why a prompt gave no JSON, in words for the person running the audit. */
function failureReason(reply: ModelReply): string {
  if (reply.stopReason === "max_tokens")
    return `the reply was cut off at the model's length limit (${Math.round(reply.text.length / 1000)}K characters written)`;
  if (!reply.text.trim())
    return `the model sent back an empty reply (finish reason: ${reply.stopReason ?? "none given"})`;
  return `the reply wasn't a JSON object (${Math.round(reply.text.length / 1000)}K characters, starting "${reply.text.trim().slice(0, 80).replace(/\s+/g, " ")}…")`;
}

/**
 * One prompt (plus one retry if the reply isn't JSON). Returns null if it never gave JSON.
 * An unreadable reply is saved with the results for checking, except from a
 * `sensitive` prompt (Step 1's field map and identities, which see real names
 * and emails): then only a note is saved, never the reply's text.
 */
async function ask(
  ctx: Ctx,
  def: StepDef,
  part: string,
  blocks: string[],
  opts: { sensitive?: boolean; quiet?: boolean; splittable?: boolean } = {},
): Promise<{ json: Json | null; cutOff: boolean; why: string }> {
  const label = `Phase ${def.phase} · Step ${def.step} · ${part}`;
  // Quiet: the caller (runBatches) shows one progress line for all the prompts it has running.
  const progress = opts.quiet ? () => {} : ctx.progress;
  let lastText = "";
  let why = "";
  let note: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const head = `${label}${attempt ? " (retry)" : ""}`;
    progress(`${head}…`);
    // Reasoning models can think for minutes before writing anything, so the
    // elapsed time keeps the progress line moving while they do.
    const started = Date.now();
    let chars = 0;
    const show = () => {
      const secs = Math.floor((Date.now() - started) / 1000);
      const elapsed = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
      progress(
        `${head} · ${chars ? `${Math.round(chars / 1000)}K characters written` : "thinking…"} (${elapsed})`,
      );
    };
    const ticker = opts.quiet ? undefined : setInterval(show, 1000);
    let reply: ModelReply;
    try {
      reply = await ctx.client.call({
        system: systemPrompt(def),
        blocks: [
          ...phaseDocuments(def.phase),
          ...blocks,
          ...(note ? [note] : []),
        ],
        signal: ctx.signal,
        onChars: (n) => {
          chars = n;
          show();
        },
      });
    } finally {
      clearInterval(ticker);
    }
    // A lone object wrapped in an array is taken as that object.
    const raw =
      Array.isArray(reply.json) && reply.json.length === 1 ? reply.json[0] : reply.json;
    const json =
      raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Json) : null;
    ctx.calls.push({
      step: def.step,
      part,
      attempt,
      stop_reason: reply.stopReason,
      model: reply.model,
      input_tokens: reply.usage.inputTokens,
      output_tokens: reply.usage.outputTokens,
      valid_json: !!json,
    });
    if (json) return { json, cutOff: false, why: "" };
    lastText = reply.text;
    why = failureReason(reply);
    const cutOff = reply.stopReason === "max_tokens";
    // A batch that can be split is sent again as two halves by runBatches; anything else is asked for a shorter reply.
    if (cutOff && opts.splittable) return { json: null, cutOff: true, why };
    note = cutOff ? SHORTER_NOTE : reply.text.trim() ? RETRY_NOTE : EMPTY_NOTE;
    // Shown in the browser console, so a failed step can be looked into even when nothing is saved to Drive.
    if (!opts.sensitive) console.warn(`[audit] ${label}: ${why}. Reply text:\n${reply.text}`);
  }
  ctx.rawReplies.push({
    name: `phase_${def.phase}_step_${def.step}_${part.replace(/\W+/g, "_").toLowerCase()}_raw.txt`,
    mimeType: "text/plain",
    content: opts.sensitive
      ? "The reply to this prompt could not be read as JSON. Its text is not saved, because this prompt sees real names and emails."
      : lastText,
  });
  return { json: null, cutOff: false, why };
}

interface Unit {
  text: string;
}

/** Packs units into batches of about DATA_BUDGET tokens. A unit bigger than the budget goes alone. */
function pack<T extends Unit>(units: T[]): T[][] {
  const batches: T[][] = [];
  let cur: T[] = [];
  let size = 0;
  for (const u of units) {
    const t = estimateTokens(u.text.length);
    if (cur.length && size + t > DATA_BUDGET) {
      batches.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(u);
    size += t;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

/**
 * Sends units in as many prompts as needed and merges the replies. A batch whose
 * reply was cut off is split in two and sent again.
 */
async function runBatches<T extends Unit>(
  ctx: Ctx,
  def: StepDef,
  units: T[],
  build: (batch: T[], index: number, total: number) => string[],
): Promise<Json> {
  const batches = pack(units);
  const total = batches.length;
  // Results stay in batch order, so the merged output (and each prompt's text, which
  // resume matches on) is the same however the parallel prompts finish.
  const results: (Json[] | null)[] = batches.map(() => null);
  let sent = 0;
  let failed = 0;
  let done = 0;
  let running = 0;
  let lastWhy = "";

  // One progress line for the whole step while several prompts run at once.
  const started = Date.now();
  const show = () => {
    const secs = Math.floor((Date.now() - started) / 1000);
    const elapsed = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
    ctx.progress(
      `Phase ${def.phase} · Step ${def.step} · ${done} of ${total} prompts done` +
        `${running ? `, ${running} running` : ""} (${elapsed})`,
    );
  };
  const quiet = total > 1;

  // A reply cut off at the length limit is retried as two smaller halves, one after the other.
  const runOne = async (batch: T[], i: number, part: string): Promise<Json[]> => {
    sent++;
    const r = await ask(ctx, def, part, build(batch, i + 1, total), { quiet, splittable: batch.length > 1 });
    if (r.cutOff && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2);
      return [
        ...(await runOne(batch.slice(0, mid), i, `${part}, half 1 of 2`)),
        ...(await runOne(batch.slice(mid), i, `${part}, half 2 of 2`)),
      ];
    }
    if (r.json) return [r.json];
    failed++;
    lastWhy = r.why;
    return [];
  };

  let next = 0;
  // Once one prompt fails for good, the others finish the prompt they are on and start no more.
  let stopped = false;
  const worker = async () => {
    while (next < total && !stopped) {
      if (ctx.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const i = next++;
      running++;
      if (quiet) show();
      try {
        results[i] = await runOne(batches[i], i, `prompt ${i + 1} of ${total}`);
      } catch (e) {
        stopped = true;
        throw e;
      } finally {
        running--;
        done++;
        if (quiet) show();
      }
    }
  };
  const ticker = quiet ? setInterval(show, 1000) : undefined;
  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL_PROMPTS, total) }, worker));
  } finally {
    clearInterval(ticker);
  }

  const ok = results.flatMap((r) => r ?? []);
  if (!ok.length)
    throw new AuditRunError(
      `Step ${def.step} produced no usable output: ${failed} prompt(s) failed. Last problem: ${lastWhy}.`,
    );
  const merged = mergeResults(ok);
  if (failed)
    merged.pipeline_warnings = [
      `${failed} of ${sent} prompts in this step gave no usable JSON; their raw replies are saved.`,
    ];
  return merged;
}

/** Arrays are concatenated across prompts; anything else is kept per prompt. */
function mergeResults(list: Json[]): Json {
  if (list.length === 1) return list[0];
  const out: Json = {};
  for (const r of list) {
    for (const [k, v] of Object.entries(r)) {
      if (Array.isArray(v)) out[k] = [...((out[k] as unknown[]) ?? []), ...v];
      else ((out[`${k}_by_prompt`] ??= []) as unknown[]).push(v);
    }
  }
  return out;
}

const task = (def: StepDef, part: string, body: string) =>
  `PIPELINE TASK (Step ${def.step}, ${part})\n${body}`;

// ---------------------------------------------------------------------------
// Step 1 (timelines): field map → identities → timelines by person
// ---------------------------------------------------------------------------

async function ensureIdentity(
  ctx: Ctx,
  def: StepDef,
): Promise<{ identity: Identity; meta: Json }> {
  if (ctx.identity) return { identity: ctx.identity, meta: {} };
  const files = ctx.data.files;

  // 1. Field map, from the first records of each file.
  const samples = files.map(
    (f) =>
      `${fileBlock(f, f.records.slice(0, 15))}\n(${f.records.length} records in this file in total)` +
      (f.kind === "json" && f.columns
        ? `\nField names in this file (use these exactly): ${f.columns.join(", ")}`
        : ""),
  );
  const fm = await ask(
    ctx,
    def,
    "field map",
    [
      task(
        def,
        "field map",
        "You are seeing only the first records of each file. Build the field map and readiness notes described in the brief. " +
          "Return only this JSON:\n" +
          '{"field_map":[{"concept":"","file_id":"","fields":[""],"unit":"","transformation":"","status":"found|candidate|missing"}],' +
          '"files":[{"file_id":"F1","person_fields":[""],"team_field":null,"work_item_fields":[""],"ledger":"scheduled|reported|planned|events|other",' +
          '"time_fields":{"start":null,"end":null,"date":null,"hours":null,"status":null,"submitted":null,"approved":null,"created":null,"modified":null,"period_end":null,"billable":null,"title":null}}],' +
          '"assumptions":[""],"open_questions":[""]}\n' +
          "person_fields: the exact column names (CSV), property names (calendar: ORGANIZER, ATTENDEE) or dotted field paths " +
          '(JSON files: the text before "=", e.g. data.OwnerId or data.payload.headers.From) that identify a person. ' +
          "Use the same naming for team_field and work_item_fields. " +
          "team_field: the column naming the person's team, or null. work_item_fields: columns holding a project, engagement, booking or work-item code. " +
          "ledger: scheduled (calendar events with a start and end), reported (time entries: a date and hours), planned (bookings or assignments: a date range and hours), " +
          "events (any other stream of timestamped activity: messages, record edits, status changes), or other (no usable times). " +
          "time_fields: the field holding each concept in that file, named the same way, or null. hours: hours or duration (say minutes in the unit if it is minutes). " +
          "submitted/approved: when a time entry was submitted and approved. created/modified: when a record was made and last changed. period_end: the end of a timesheet period. " +
          "title: a subject or summary. Code builds the timelines from these fields, so name them exactly.",
      ),
      samples.join("\n\n"),
    ],
    { sensitive: true },
  );
  if (!fm.json)
    throw new AuditRunError(
      `Step 1 could not build a field map from these files: ${fm.why}.`,
    );

  const fileFields = new Map<
    string,
    { person: string[]; team: string | null; workItem: string[] }
  >();
  for (const f of (fm.json.files as any[]) ?? []) {
    if (!f?.file_id) continue;
    const file = files.find((x) => x.id === String(f.file_id));
    // The model's names are matched to real column names leniently (case, or the last part of a dotted path).
    const fix = (n: unknown) =>
      file ? resolveField(file, String(n)) : String(n);
    fileFields.set(String(f.file_id), {
      person: Array.isArray(f.person_fields)
        ? f.person_fields
            .map(fix)
            .filter((x: string | null): x is string => !!x)
        : [],
      team: typeof f.team_field === "string" ? fix(f.team_field) : null,
      workItem: Array.isArray(f.work_item_fields)
        ? f.work_item_fields
            .map(fix)
            .filter((x: string | null): x is string => !!x)
        : [],
    });
  }

  // If the model named no usable person columns for a table-like file, pick them by name instead.
  for (const f of files) {
    if (f.kind !== "csv" && f.kind !== "json") continue;
    const cur = fileFields.get(f.id);
    if (cur?.person.length) continue;
    const guessed = guessPersonFields(f);
    if (!guessed.length) continue;
    fileFields.set(f.id, {
      person: guessed,
      team: cur?.team ?? null,
      workItem: cur?.workItem ?? [],
    });
  }

  // Each file's ledger and time fields, for the timelines code builds. Names are matched leniently; gaps are filled by column name.
  const roles = new Map<string, FileRoles>();
  const given = new Map<string, any>(
    ((fm.json.files as any[]) ?? []).filter((x) => x?.file_id).map((x) => [String(x.file_id), x]),
  );
  for (const f of files) {
    const g = given.get(f.id);
    const time: TimeFields = {};
    for (const key of TIME_FIELD_NAMES) {
      const v = g?.time_fields?.[key];
      if (typeof v !== "string" || !v.trim()) continue;
      const resolved = resolveField(f, v);
      // Calendar properties are named without their parameters (DTSTART, not DTSTART;TZID=…).
      if (resolved) time[key] = f.kind === "ics" ? resolved.split(";")[0].trim().toUpperCase() : resolved;
    }
    const filled = f.kind === "csv" || f.kind === "json" ? guessTimeFields(f, time) : time;
    const ledger: Ledger = LEDGERS.includes(g?.ledger) ? g.ledger : guessLedger(f, filled);
    roles.set(f.id, { ledger, time: filled, workItem: fileFields.get(f.id)?.workItem ?? [] });
  }

  // 2. Identities, from the distinct identifier values only (not the full records).
  const tuples = collectIdentityTuples(files, fileFields);
  if (!tuples.length) {
    const seen = files
      .map(
        (f) =>
          `${f.id} (${f.path}, ${f.kind}, ${f.records.length} records): person fields ${JSON.stringify(fileFields.get(f.id)?.person ?? [])}; columns ${(f.columns ?? []).slice(0, 25).join(", ") || "none"}`,
      )
      .join("\n");
    throw new AuditRunError(
      `Step 1 found no columns identifying people, so timelines cannot be built. Phase 1 needs a person identifier.\nWhat was read:\n${seen}`,
    );
  }
  const tupleText = tuples
    .map(
      (t) =>
        `${t.example} ${t.fields.join("/")}: ${t.values.join(" | ")}${t.team ? ` (team: ${t.team})` : ""} ×${t.count}`,
    )
    .join("\n");

  let people: Person[];
  let review: unknown[] = [];
  let method: string;
  if (estimateTokens(tupleText.length) <= DATA_BUDGET * 2) {
    const id = await ask(
      ctx,
      def,
      "identities",
      [
        task(
          def,
          "identities",
          "Below is every distinct combination of person identifiers in the data, with an example record handle and a count. " +
            "Resolve who is who following the brief's identity rules (merge only at probability >= 0.95; borderline pairs stay separate and go on the review list). " +
            "Assign person IDs P001, P002, … in order. Copy identifier values exactly as written; every value listed must belong to exactly one person. " +
            "Return only this JSON:\n" +
            '{"people":[{"person_id":"P001","team_id":null,"identifiers":[""]}],"identity_review":[{"records":["F1:R3","F2:E7"],"match_probability":0.8,"reason":""}]}',
        ),
        tupleText,
      ],
      { sensitive: true },
    );
    if (!id.json)
      throw new AuditRunError(`Step 1 could not resolve identities: ${id.why}.`);
    people = ((id.json.people as any[]) ?? [])
      .filter((p) => p?.person_id)
      .map((p) => ({
        person_id: String(p.person_id),
        team_id: p.team_id == null ? null : String(p.team_id),
        identifiers: Array.isArray(p.identifiers)
          ? p.identifiers.map(String)
          : [],
      }));
    review = Array.isArray(id.json.identity_review)
      ? id.json.identity_review
      : [];
    method = "Model, from distinct identifier combinations";
  } else {
    people = exactMatchPeople(tuples);
    method =
      "Exact matching in code only (too many identities for one prompt); no fuzzy matches were made";
  }

  // Identifiers the model left out still need a person, so nothing silently drops.
  // First attach them to a person they share an exact value with (repeating until
  // nothing changes, so links through other records are followed), then group the
  // rest by exact shared values.
  const known = new Map<string, string>();
  const byId = new Map(people.map((p) => [p.person_id, p]));
  for (const p of people)
    for (const v of p.identifiers) known.set(norm(v), p.person_id);
  for (let changed = true; changed;) {
    changed = false;
    for (const t of tuples) {
      const hit = t.values.find((v) => known.has(norm(v)));
      if (!hit) continue;
      const person = byId.get(known.get(norm(hit))!)!;
      for (const v of t.values) {
        if (known.has(norm(v))) continue;
        person.identifiers.push(v);
        known.set(norm(v), person.person_id);
        changed = true;
      }
    }
  }
  const rest = tuples.filter((t) => !t.values.some((v) => known.has(norm(v))));
  const added = exactMatchPeople(rest).map((p, i) => ({
    ...p,
    person_id: `P${String(people.length + i + 1).padStart(3, "0")}`,
  }));
  for (const p of added) {
    people.push(p);
    byId.set(p.person_id, p);
    for (const v of p.identifiers) known.set(norm(v), p.person_id);
  }
  // A person with no team yet takes the team from any of their records that names one.
  for (const t of tuples) {
    const person = t.team
      ? byId.get(known.get(norm(t.values[0])) ?? "")
      : undefined;
    if (person && !person.team_id) person.team_id = t.team;
  }

  // 3. Which records belong to whom.
  const recordPeople = new Map<string, string[]>();
  for (const f of files) {
    for (const r of f.records) {
      const ids = new Set<string>();
      for (const v of identifiersIn(f, r, fileFields.get(f.id))) {
        const pid = known.get(norm(v));
        if (pid) ids.add(pid);
      }
      if (ids.size) recordPeople.set(r.handle, [...ids]);
    }
  }

  ctx.identity = {
    people,
    fileFields,
    recordPeople,
    roles,
    personOf: (value) => known.get(norm(value)),
    scrub: makeScrubber(people),
    scrubWords: makeWordScrubber(people),
  };
  return {
    identity: ctx.identity,
    meta: {
      field_map: fm.json.field_map ?? [],
      assumptions: fm.json.assumptions ?? [],
      open_questions: fm.json.open_questions ?? [],
      identity_method: method,
      ...(added.length ? { identities_added_by_code: added.length } : {}),
      identity_review: review,
    },
  };
}

async function runTimelines(ctx: Ctx, def: StepDef): Promise<Json> {
  const { identity, meta } = await ensureIdentity(ctx, def);
  const unassigned = ctx.data.files.reduce(
    (n, f) =>
      n + f.records.filter((r) => !identity.recordPeople.has(r.handle)).length,
    0,
  );

  // The timelines themselves are sorting and arithmetic over every record: code does them, not the AI.
  ctx.progress(`Phase ${def.phase} · Step ${def.step} · building timelines from every record…`);
  const built = buildTimelines({
    files: ctx.data.files,
    people: identity.people,
    recordPeople: identity.recordPeople,
    roles: identity.roles,
    personOf: identity.personOf,
    scrub: identity.scrub,
    today: new Date().toISOString().slice(0, 10),
  });
  ctx.reported = built.reported;
  ctx.summaries = built.summaries;
  const result: Json = { timelines: built.timelines };
  const ledgers = Object.fromEntries(
    ctx.data.files.map((f) => {
      const r = identity.roles.get(f.id);
      return [f.id, r ? { ledger: r.ledger, ...r.time } : { ledger: "other" }];
    }),
  );

  // The field map's notes and the identity review were written by the model after
  // it saw real names, so they get the same scrubbing as the data; the review's
  // free-text reasons also lose any single word of a name.
  const { identity_review, open_questions, ...runMeta } = scrubDeep(
    meta,
    identity.scrub,
  ) as Json;
  // Which files each person appears in, in one pass over the records.
  const filesOf = new Map<string, Set<string>>();
  for (const f of ctx.data.files)
    for (const r of f.records)
      for (const pid of identity.recordPeople.get(r.handle) ?? [])
        (filesOf.get(pid) ?? filesOf.set(pid, new Set()).get(pid)!).add(f.id);

  const out: Json = {
    run_metadata: {
      ...runMeta,
      ...(({ files_included, files_skipped }) => ({
        files_used: files_included,
        files_skipped,
      }))(fileListForResults(ctx.data, identity)),
      records_without_a_person: unassigned,
      timeline_parameters: built.parameters,
      ledgers_and_time_fields: ledgers,
    },
    people: identity.people.map((p) => ({
      person_id: p.person_id,
      team_id: p.team_id,
      source_files: [...(filesOf.get(p.person_id) ?? [])],
    })),
    identity_review: scrubDeep(identity_review ?? [], identity.scrubWords),
    ...result,
    open_questions: (open_questions as unknown[]) ?? [],
  };
  // Later steps read each person's totals, not every timeline entry (which would take dozens of prompts to send).
  const { timelines: _all, ...rest } = out;
  ctx.forLater.set(def.step, {
    ...rest,
    person_summaries: built.summaries,
    person_summaries_note:
      "Computed in code from every record: totals per person, per ISO week and per work item, cleaning counts, delays in working days, " +
      "work-item switching and calendar fragmentation. The full timelines are saved with the results.",
  });
  return out;
}

// ---------------------------------------------------------------------------
// Step 3 (tasks): events grouped by work-item key
// ---------------------------------------------------------------------------

async function runTasks(ctx: Ctx, def: StepDef): Promise<Json> {
  const { identity } = await ensureIdentity(ctx, def);
  const groups = new Map<string, Map<string, AuditRecord[]>>();
  const add = (key: string, fileId: string, r: AuditRecord) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = new Map<string, AuditRecord[]>()));
    const list = g.get(fileId);
    if (list) list.push(r);
    else g.set(fileId, [r]);
  };

  for (const f of ctx.data.files) {
    const fields = identity.fileFields.get(f.id);
    f.records.forEach((r, i) => {
      let key = "";
      if ((f.kind === "csv" || f.kind === "json") && fields?.workItem.length) {
        key = fields.workItem
          .map((c) => r.cells?.[c] ?? "")
          .filter(Boolean)
          .join(" / ");
      } else if (f.kind === "ics") {
        // Recurring meetings share a title; dates and numbers are dropped so each series groups together.
        key = (r.text.match(/SUMMARY[^:]*:([^|]+)/)?.[1] ?? "")
          .toLowerCase()
          .replace(/[\d/.-]+/g, "")
          .trim();
      }
      add(
        key
          ? `work item: ${key}`
          : `${f.id} records without a work-item key, part ${Math.floor(i / UNKEYED_CHUNK) + 1}`,
        f.id,
        r,
      );
    });
  }

  const files = new Map(ctx.data.files.map((f) => [f.id, f]));
  const totalRecords = [...groups.values()].reduce((n, g) => n + [...g.values()].reduce((m, l) => m + l.length, 0), 0);

  /** Up to `show` records of a group: its first and last, and the rest evenly spread. */
  const pick = (recs: AuditRecord[], show: number) => {
    if (recs.length <= show) return recs;
    const idx = new Set<number>();
    for (let i = 0; i < show; i++) idx.add(Math.round((i * (recs.length - 1)) / (show - 1)));
    return [...idx].sort((a, b) => a - b).map((i) => recs[i]);
  };
  // Big groups are shown in less detail until the step fits in about TASK_PROMPT_TARGET prompts:
  // the AI describes a task from examples, and the counts it needs come from code.
  const build = (show: number) => {
    let shown = 0;
    const list = [...groups.entries()].map(([key, byFile]) => {
      const all = [...byFile.values()].reduce((n, l) => n + l.length, 0);
      const people = new Set<string>();
      for (const recs of byFile.values()) for (const r of recs) for (const p of identity.recordPeople.get(r.handle) ?? []) people.add(p);
      const perFile = Math.max(2, Math.ceil(show / byFile.size));
      const blocks = [...byFile.entries()].map(([fid, recs]) => {
        const chosen = pick(recs, perFile);
        shown += chosen.length;
        return fileBlock(files.get(fid)!, chosen.map((r) => ({ ...r, text: identity.scrub(r.text) })));
      });
      const counts = [...byFile.entries()].map(([fid, recs]) => `${fid}: ${recs.length}`).join(", ");
      return {
        text:
          `<group key="${identity.scrub(key).replace(/"/g, "'")}" records="${all}" by_file="${counts}" people="${[...people].join(",")}"` +
          `${all > show ? ` shown="examples: first, last and evenly spread"` : ""}>\n` +
          blocks.join("\n") +
          "\n</group>",
      };
    });
    return { list, shown };
  };
  let built = build(GROUP_SHOW[0]);
  for (const show of GROUP_SHOW.slice(1)) {
    const tokens = built.list.reduce((n, u) => n + estimateTokens(u.text.length), 0);
    if (tokens <= TASK_PROMPT_TARGET * DATA_BUDGET) break;
    built = build(show);
  }
  const units = built.list;
  const peopleList = identity.people
    .map((p) => `${p.person_id}${p.team_id ? ` (team ${p.team_id})` : ""}`)
    .join("; ");

  const result = await runBatches(ctx, def, units, (_batch, i, n) => [
    task(
      def,
      `task records, prompt ${i} of ${n}`,
      "The events below are grouped by shared work-item key (or by file where they have none), with names and emails already replaced by person IDs. " +
        `PEOPLE: ${peopleList}\n` +
        "Create task records for these events only, following the brief's Step 3 rules. A task record may cite only handles in this prompt. " +
        "A group with more records than it shows lists examples only: its records, by_file and people attributes give the whole group, so describe the task from the examples and use those counts, not the number of examples. " +
        'Return only this JSON:\n{"task_records":[/* as the brief defines */],"open_questions":[""]}',
    ),
    _batch.map((u) => u.text).join("\n\n"),
  ]);
  return {
    run_metadata: {
      grouping:
        "Events grouped by work-item key; calendar events by title; records without a key in file-order chunks",
      groups: units.length,
      records: totalRecords,
      records_shown_to_the_ai: built.shown,
      ...(built.shown < totalRecords
        ? {
            detail_note:
              "Large groups were shown as examples (first, last and evenly spread) with their full record counts, so the step stays within its time budget. Hours come from code in Step 1, from every record.",
          }
        : {}),
    },
    ...result,
  };
}

// ---------------------------------------------------------------------------
// Steps that work team by team (Step 4)
// ---------------------------------------------------------------------------

async function runByTeam(ctx: Ctx, def: StepDef): Promise<Json> {
  const { identity } = await ensureIdentity(ctx, def);
  const tasks = (ctx.outputs.get(3)?.task_records as any[]) ?? [];
  const otherInputs = def.inputs
    .filter((s) => s !== 1 && s !== 3 && ctx.outputs.has(s))
    .map(
      (s) =>
        `<step_${s}_output>\n${JSON.stringify(ctx.forLater.get(s) ?? ctx.outputs.get(s))}\n</step_${s}_output>`,
    );

  const teams = new Map<string, Person[]>();
  for (const p of identity.people) {
    const key = p.team_id ?? "(no team in the data)";
    teams.set(key, [...(teams.get(key) ?? []), p]);
  }

  // Hours by task type, in code: a time entry cited by a Step 3 task record takes that task's
  // category (Unclassified when its evidence is insufficient); otherwise the category most of its
  // work item's cited entries have; otherwise Unclassified.
  const HANDLE = /\b[A-Z]{1,3}\d+:[A-Z]\d+\b/g;
  const categoryOf = new Map<string, string>();
  for (const t of tasks) {
    const cat =
      t?.epistemic_confidence === "insufficient_evidence" || typeof t?.task_category !== "string"
        ? "unclassified"
        : t.task_category;
    for (const h of JSON.stringify(t).match(HANDLE) ?? []) if (!categoryOf.has(h)) categoryOf.set(h, cat);
  }
  const itemVotes = new Map<string, Map<string, number>>();
  for (const entries of ctx.reported.values())
    for (const e of entries) {
      const cat = categoryOf.get(e.handle);
      if (!cat || !e.work_item) continue;
      const votes = itemVotes.get(e.work_item) ?? new Map<string, number>();
      votes.set(cat, (votes.get(cat) ?? 0) + e.hours);
      itemVotes.set(e.work_item, votes);
    }
  const itemCategory = new Map(
    [...itemVotes].map(([item, votes]) => [item, [...votes].sort((a, b) => b[1] - a[1])[0][0]]),
  );
  const hoursByCategory = (pid: string) => {
    const out: Record<string, number> = { unclassified: 0 };
    let fromTask = 0;
    let fromItem = 0;
    for (const e of ctx.reported.get(pid) ?? []) {
      const direct = categoryOf.get(e.handle);
      const cat = direct ?? (e.work_item ? itemCategory.get(e.work_item) : undefined) ?? "unclassified";
      if (direct) fromTask += e.hours;
      else if (cat !== "unclassified") fromItem += e.hours;
      out[cat] = Math.round(((out[cat] ?? 0) + e.hours) * 100) / 100;
    }
    return {
      hours: out,
      basis: { hours_from_cited_task_records: Math.round(fromTask * 10) / 10, hours_from_work_item_code: Math.round(fromItem * 10) / 10 },
    };
  };
  const summaryOf = new Map(ctx.summaries.map((x) => [String(x.person_id), x]));

  /** One person's code-computed totals and hours by task type, and their task records in brief. */
  const memberText = (m: Person) =>
    `<person id="${m.person_id}">\n` +
    `<totals_from_code>${JSON.stringify(summaryOf.get(m.person_id) ?? { note: "no dated records" })}</totals_from_code>\n` +
    `<logged_hours_by_task_category>${JSON.stringify(hoursByCategory(m.person_id))}</logged_hours_by_task_category>\n</person>`;

  /** A team's task records, without the evidence quotes (Step 4 counts them; Step 3 saved them in full). */
  const teamTasks = (members: Person[]) => {
    const ids = new Set(members.map((m) => m.person_id));
    const rows = tasks
      .filter((t) => (t?.participants ?? []).some((p: any) => ids.has(p?.actor_id)))
      .map((t) => ({
        task_id: t.task_id,
        task_category: t.task_category,
        outcome_status: t.outcome_status,
        epistemic_confidence: t.epistemic_confidence,
        participants: t.participants,
        tools_used: t.tools_used,
      }));
    return `<task_records count="${rows.length}">${JSON.stringify(rows)}</task_records>`;
  };

  const small: { team: string; text: string }[] = [];
  const results: Json[] = [];
  for (const [team, members] of teams) {
    const parts = members.map((m) => ({
      id: m.person_id,
      text: memberText(m),
    }));
    const text = `<team id="${team}" people="${members.map((m) => m.person_id).join(",")}">\n${teamTasks(members)}\n${parts.map((p) => p.text).join("\n")}\n</team>`;
    if (estimateTokens(text.length) <= DATA_BUDGET) {
      small.push({ team, text });
      continue;
    }

    // Too big for one prompt: person-level values a few people at a time, then one prompt combines them for the team.
    const partResults = await runBatches(ctx, def, parts, (batch, i, n) => [
      task(
        def,
        `team ${team}, part ${i} of ${n}`,
        `Team ${team} has too much data for one prompt, so it is split into ${n} parts; this part holds ${batch.map((b) => b.id).join(", ")}. ` +
          "Compute the person-level values behind every Step 4 measure for these people only. Do not compute team-level results; a later prompt combines the parts. " +
          'Return only this JSON:\n{"working_person_values":[{"team_id":"","measure_id":"","person_id":"","value":0,"unit":""}],' +
          '"working_part_notes":{"rows_excluded":[{"handle":"","reason":""}],"readiness":{}},"open_questions":[""]}',
      ),
      ...otherInputs,
      batch.map((b) => b.text).join("\n\n"),
    ]);
    const combine = await ask(ctx, def, `team ${team}, combine`, [
      task(
        def,
        `team ${team}, combine`,
        `Below are the person-level values and notes for all ${members.length} people in team ${team}, computed in separate prompts from their records. ` +
          "Produce this step's team-level sections for this team from them. Keep working_person_values in your reply unchanged so later steps can use them. " +
          "Return only a JSON object with the sections this step produces.",
      ),
      JSON.stringify(partResults),
    ]);
    if (combine.json) results.push(combine.json);
    else
      results.push({
        pipeline_warnings: [
          `Team ${team}: the combining prompt gave no usable JSON; its raw reply is saved.`,
        ],
      });
  }

  if (small.length) {
    results.push(
      await runBatches(ctx, def, small, (batch, i, n) => [
        task(
          def,
          `teams ${batch.map((u) => u.team).join(", ")}, prompt ${i} of ${n}`,
          "This prompt holds the data for the team(s) below only: each person's totals computed in code from every record (Phase 1 timelines), their logged hours by Step 3 task category, and the team's task records. " +
            "These totals are exact counts over all the records; build every measure from them and do not ask for the raw records. " +
            "Do this step for these teams only; comparisons across all teams happen in a later step. " +
            "Return only a JSON object with the sections this step produces.",
        ),
        ...otherInputs,
        batch.map((u) => u.text).join("\n\n"),
      ]),
    );
  }
  return mergeResults(results);
}

// ---------------------------------------------------------------------------
// Step 5: code compares the teams; the AI interprets the results
// ---------------------------------------------------------------------------

/**
 * The tests, effect sizes, suppression and baselines are arithmetic over Step 4's
 * person-level values, so code does them (compareTeams.ts). One small prompt then
 * checks confounders, applies complementary suppression and writes the hypotheses
 * and summary. If that prompt fails, the code's comparisons are still kept.
 */
async function runCompare(ctx: Ctx, def: StepDef): Promise<Json> {
  const values = readPersonValues(ctx.working.get(4)?.working_person_values);
  // Without person-level values there is nothing for code to test: the AI works from Step 4's team results.
  if (!values.length) return runOnOutputs(ctx, def);

  const coverage = new Map<string, TeamCoverage & { window: number; logged: number }>();
  for (const p of ctx.summaries) {
    const team = p.team_id == null ? null : String(p.team_id);
    if (!team) continue;
    const c = coverage.get(team) ?? { coverage: null, people: 0, window: 0, logged: 0 };
    if (Number(p.active_workdays) > 0) c.people++;
    c.window += Number(p.workdays_in_window) || 0;
    c.logged += Number(p.workdays_with_logged_hours) || 0;
    coverage.set(team, c);
  }
  for (const c of coverage.values()) c.coverage = c.window ? c.logged / c.window : null;

  const stats = compareTeams(values, coverage);
  const compact = stats.comparisons.map((c) => ({
    finding_id: c.finding_id,
    team_id: c.team_id,
    measure_id: c.measure_id,
    unit: c.unit,
    team: c.team_value && { median: c.team_value.median, iqr: [c.team_value.q1, c.team_value.q3], p90: c.team_value.p90 },
    baseline: c.baseline_value && { median: c.baseline_value.median, iqr: [c.baseline_value.q1, c.baseline_value.q3] },
    n: c.n_people,
    n_baseline: c.n_baseline,
    coverage: c.coverage,
    delta: c.effect_size?.cliffs_delta ?? null,
    adj_p: c.adjusted_p,
    verdict: c.verdict,
    ...(c.reason ? { reason: c.reason } : {}),
  }));
  const teamSizes = Object.fromEntries(
    [...coverage].map(([t, c]) => [t, { people_with_activity: c.people, time_entry_coverage: c.coverage == null ? null : Math.round(c.coverage * 1000) / 1000 }]),
  );

  const r = await ask(ctx, def, "interpret", [
    task(
      def,
      "interpret",
      "The app's code has already run every Step 5 comparison from Step 4's person-level values, following Section 5 of the brief: " +
        "one value per person, each team against all other teams (teams under 70% time-entry coverage left out), Mann–Whitney U, Cliff's delta, " +
        "Benjamini–Hochberg, minimum group size and dominance suppression. The method is in <comparison_parameters>. Do not recompute or restate these numbers. " +
        "Your part: (1) for each comparison with a notable verdict, check the Section 5.4 confounders using Step 4's output and the team sizes and coverage; " +
        "(2) apply complementary suppression where Step 4 or the comparisons would let a suppressed value be recovered by subtraction; " +
        "(3) write hypotheses_for_step7, each citing finding_ids; (4) open_questions; (5) narrative_summary, 300 words or fewer, citing finding_ids, using only numbers that appear below. " +
        "Return only this JSON:\n" +
        '{"confounders":[{"finding_id":"","confounders_checked":["grade_mix","coverage","project_phase","holidays","team_size"],"note":""}],' +
        '"complementary_suppression":[{"team_id":"","measure_id":"","reason":""}],' +
        '"hypotheses_for_step7":[{"hypothesis":"","finding_ids":[""],"evidence_type":"INFERENCE"}],"open_questions":[""],"narrative_summary":""}',
    ),
    `<step_4_output>\n${JSON.stringify(ctx.outputs.get(4) ?? {})}\n</step_4_output>`,
    `<comparison_parameters>${JSON.stringify(stats.parameters)}</comparison_parameters>\n` +
      `<teams>${JSON.stringify(teamSizes)}</teams>\n` +
      `<comparisons_from_code count="${compact.length}">${JSON.stringify(compact)}</comparisons_from_code>\n` +
      `<suppression_log_from_code>${JSON.stringify(stats.suppression_log)}</suppression_log_from_code>`,
  ]);

  const ai = r.json ?? {};
  const byId = new Map(stats.comparisons.map((c) => [c.finding_id, c]));
  for (const x of Array.isArray(ai.confounders) ? ai.confounders : []) {
    const c = byId.get(String((x as any)?.finding_id));
    if (!c) continue;
    const checked = Array.isArray((x as any).confounders_checked) ? (x as any).confounders_checked.map(String) : [];
    c.confounders_checked = [...new Set([...c.confounders_checked, ...checked])];
    if ((x as any).note) (c as any).caveats = [String((x as any).note)];
  }
  const suppression_log: Json[] = stats.suppression_log.map((x) => ({ ...x }));
  for (const x of Array.isArray(ai.complementary_suppression) ? ai.complementary_suppression : []) {
    const team = String((x as any)?.team_id ?? "");
    const measure = String((x as any)?.measure_id ?? "");
    const hits = stats.comparisons.filter((c) => c.team_id === team && c.measure_id === measure && c.verdict !== "suppressed");
    for (const c of hits) {
      Object.assign(c, {
        verdict: "suppressed",
        reason: "complementary",
        team_value: null,
        baseline_value: null,
        difference: null,
        u_statistic: null,
        p_value: null,
        effect_size: null,
        evidence_type: "INSUFFICIENT_DATA",
        evidence_refs: [],
      });
    }
    if (hits.length) suppression_log.push({ team_id: team, measure_id: measure, rule: "complementary" });
  }

  return {
    run_metadata: {
      comparison_parameters: stats.parameters,
      teams: teamSizes,
      ...(r.json ? {} : { note: `The interpreting prompt failed (${r.why}), so confounder notes, hypotheses and the summary are missing; the comparisons themselves were computed in code.` }),
    },
    step5_comparisons: stats.comparisons,
    suppression_log,
    hypotheses_for_step7: Array.isArray(ai.hypotheses_for_step7) ? ai.hypotheses_for_step7 : [],
    open_questions: Array.isArray(ai.open_questions) ? ai.open_questions : [],
    narrative_summary: typeof ai.narrative_summary === "string" ? ai.narrative_summary : "",
    ...(r.json ? {} : { pipeline_warnings: [`Step 5's interpreting prompt gave no usable JSON: ${r.why}.`] }),
  };
}

// ---------------------------------------------------------------------------
// Steps that read earlier outputs (Steps 2, 5–10)
// ---------------------------------------------------------------------------

async function runOnOutputs(ctx: Ctx, def: StepDef): Promise<Json> {
  const inputs = def.inputs
    .map((s) => ({
      step: s,
      // Working sections (Step 4's person-level values) go to Step 5's code only, never to a later prompt.
      out: ctx.forLater.get(s) ?? ctx.outputs.get(s) ?? {},
    }))
    .filter((x) => Object.keys(x.out).length);
  if (!inputs.length) {
    throw new AuditRunError(
      `Step ${def.step} needs output from step(s) ${def.inputs.join(", ")}, and none of them ran.`,
    );
  }
  const whole = inputs
    .map(
      (x) =>
        `<step_${x.step}_output>\n${JSON.stringify(x.out)}\n</step_${x.step}_output>`,
    )
    .join("\n\n");
  const intro = `Below are the saved outputs of earlier steps (${inputs.map((x) => `Step ${x.step}`).join(", ")}). Do this step using them. Return only a JSON object with the sections this step produces.`;

  if (estimateTokens(whole.length) <= DATA_BUDGET) {
    const r = await ask(ctx, def, "prompt 1 of 1", [
      task(def, "prompt 1 of 1", intro),
      whole,
    ]);
    if (!r.json)
      throw new AuditRunError(`Step ${def.step} produced no usable output: ${r.why}, even after asking again.`);
    return r.json;
  }

  // Too big for one prompt: every prompt gets the small sections, and the list items are split across prompts.
  const shared: string[] = [];
  const units: { text: string }[] = [];
  for (const x of inputs) {
    const small: Json = {};
    for (const [k, v] of Object.entries(x.out)) {
      if (Array.isArray(v)) {
        for (const item of v)
          units.push({
            text: `{"from":"step_${x.step}.${k}","item":${JSON.stringify(item)}}`,
          });
      } else small[k] = v;
    }
    if (Object.keys(small).length)
      shared.push(
        `<step_${x.step}_summary>\n${JSON.stringify(small)}\n</step_${x.step}_summary>`,
      );
  }
  return runBatches(ctx, def, units, (batch, i, n) => [
    task(
      def,
      `prompt ${i} of ${n}`,
      `${intro} The earlier outputs were too large for one prompt, so their list items are split across ${n} prompts; this prompt holds part ${i}. ` +
        "Work only from what is in this prompt; the app combines the parts.",
    ),
    ...shared,
    batch.map((u) => u.text).join("\n"),
  ]);
}

// ---------------------------------------------------------------------------
// Record helpers
// ---------------------------------------------------------------------------

interface Tuple {
  fields: string[];
  values: string[];
  team: string | null;
  count: number;
  example: string;
}

const norm = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "");

/** The identifier values in one record: the mapped columns for CSV, organizer/attendees for calendars. */
function identifiersIn(
  f: ReadFile,
  r: AuditRecord,
  fields?: { person: string[] },
): string[] {
  if (f.kind === "csv" || f.kind === "json")
    return (fields?.person ?? [])
      .map((c) => r.cells?.[c] ?? "")
      .filter((v) => v.trim());
  if (f.kind === "ics") {
    const out: string[] = [];
    for (const m of r.text.matchAll(
      /(?:ORGANIZER|ATTENDEE)([^:|]*):([^|]+)/g,
    )) {
      const cn = m[1].match(/CN="?([^;":]+)/)?.[1];
      out.push(m[2].trim().replace(/^mailto:/i, ""));
      if (cn) out.push(cn.trim());
    }
    return out;
  }
  return [];
}

/** Maps a field name from the model to a real column: exact, then case-insensitive, then by the last part of a dotted path. */
function resolveField(f: ReadFile, name: string): string | null {
  const cols = f.columns;
  if (!cols) return name; // calendars and text have no columns to check against
  const n = name.trim();
  if (cols.includes(n)) return n;
  const lower = n.toLowerCase();
  const ci = cols.find((c) => c.toLowerCase() === lower);
  if (ci) return ci;
  const bySuffix = cols.filter(
    (c) =>
      c.toLowerCase().endsWith(`.${lower}`) ||
      lower.endsWith(`.${c.toLowerCase()}`),
  );
  return bySuffix.length === 1 ? bySuffix[0] : null;
}

const PERSON_COLUMN =
  /^(email|e_?mail|owner_?id|user_?id|from|to|cc|organizer|attendee|assignee|author|employee|person|member|name|salesforce_id|slack_id|github_login|jira_account_id|created_?by|modified_?by)$/i;

/** Columns whose name says they hold a person (e.g. OwnerId, From, email). */
function guessPersonFields(f: ReadFile): string[] {
  return (f.columns ?? []).filter((c) =>
    PERSON_COLUMN.test(c.split(".").pop() ?? c),
  );
}

function collectIdentityTuples(
  files: ReadFile[],
  fileFields: Identity["fileFields"],
): Tuple[] {
  const tuples = new Map<string, Tuple>();
  for (const f of files) {
    const fields = fileFields.get(f.id);
    for (const r of f.records) {
      if (f.kind === "ics") {
        // Each organizer/attendee is its own identity (email plus display name when given).
        for (const m of r.text.matchAll(
          /(?:ORGANIZER|ATTENDEE)([^:|]*):([^|]+)/g,
        )) {
          const cn = m[1].match(/CN="?([^;":]+)/)?.[1]?.trim();
          const values = [
            m[2].trim().replace(/^mailto:/i, ""),
            ...(cn ? [cn] : []),
          ];
          bump(tuples, {
            fields: ["ORGANIZER/ATTENDEE"],
            values,
            team: null,
            example: r.handle,
          });
        }
        continue;
      }
      const values = identifiersIn(f, r, fields);
      if (!values.length) continue;
      const team = fields?.team ? r.cells?.[fields.team] || null : null;
      bump(tuples, { fields: fields!.person, values, team, example: r.handle });
    }
  }
  return [...tuples.values()];
}

function bump(map: Map<string, Tuple>, t: Omit<Tuple, "count">) {
  const key = `${t.values.map(norm).join("|")}#${t.team ?? ""}`;
  const cur = map.get(key);
  if (cur) cur.count++;
  else map.set(key, { ...t, count: 1 });
}

/** Fallback when there are too many identities for one prompt: people share an identity only if they share an exact value. */
function exactMatchPeople(tuples: Tuple[]): Person[] {
  const parent = tuples.map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const owner = new Map<string, number>();
  tuples.forEach((t, i) =>
    t.values.forEach((v) => {
      const o = owner.get(norm(v));
      if (o === undefined) owner.set(norm(v), i);
      else parent[find(i)] = find(o);
    }),
  );
  const groups = new Map<number, Tuple[]>();
  tuples.forEach((t, i) =>
    groups.set(find(i), [...(groups.get(find(i)) ?? []), t]),
  );
  return [...groups.values()].map((g, i) => ({
    person_id: `P${String(i + 1).padStart(3, "0")}`,
    team_id: g.find((t) => t.team)?.team ?? null,
    identifiers: [...new Set(g.flatMap((t) => t.values))],
  }));
}

/** Replaces every known identifier (3+ characters) with its person ID, longest first. */
function makeScrubber(people: Person[]): (text: string) => string {
  const pairs = people
    .flatMap((p) =>
      p.identifiers
        .filter((v) => v.trim().length >= 3)
        .map((v) => [v.trim(), p.person_id] as const),
    )
    .sort((a, b) => b[0].length - a[0].length);
  if (!pairs.length) return (t) => t;
  const lookup = new Map(pairs.map(([v, id]) => [v.toLowerCase(), id]));
  const re = new RegExp(
    pairs.map(([v]) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "gi",
  );
  return (text) => text.replace(re, (m) => lookup.get(m.toLowerCase()) ?? m);
}

/**
 * A stricter scrubber for the model's free text about identities: besides whole
 * identifier values, any word of one (a first or last name, an email's name
 * part) becomes [name]. It over-redacts rather than miss a name.
 */
function makeWordScrubber(people: Person[]): (text: string) => string {
  const whole = makeScrubber(people);
  const words = new Set<string>();
  for (const p of people)
    for (const v of p.identifiers)
      for (const w of v.split(/[^\p{L}\p{N}'’-]+/u))
        if (w.length >= 3 && !/^\d+$/.test(w)) words.add(w.toLowerCase());
  if (!words.size) return whole;
  const list = [...words]
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // No lookbehind (unsupported on older Safari/iOS): capture the preceding
  // boundary character instead and put it back. The trailing lookahead doesn't
  // consume, so back-to-back words separated by one character still match.
  const re = new RegExp(
    `(^|[^\\p{L}\\p{N}])(?:${list.join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );
  return (text) => whole(text).replace(re, "$1[name]");
}

/**
 * The data files, for the saved results. File names can contain people's names,
 * so any word of a known identifier becomes [name]. If Step 1 stopped before
 * learning who is who, names can't be recognized, so files are listed by ID and
 * type only (the app still shows their full paths on this device).
 */
function fileListForResults(
  data: ReadResult,
  identity: Identity | null,
): { files_included: Json[]; files_skipped: Json[] } {
  const ext = (path: string) =>
    /\.([A-Za-z0-9]{1,8})$/.exec(path)?.[1]?.toLowerCase() ?? "";
  const where = (path: string): Json =>
    identity
      ? { path: identity.scrubWords(path) }
      : {
          path: null,
          type: ext(path),
          note: "File name withheld: Step 1 did not finish, so names in it could not be removed.",
        };
  return {
    files_included: data.files.map((f) => ({
      id: f.id,
      ...where(f.path),
      kind: f.kind,
      records: f.records.length,
    })),
    files_skipped: data.skipped.map((f) => ({
      ...where(f.path),
      reason: f.reason,
    })),
  };
}

/** Applies `scrub` to every string inside a JSON value (keys included). */
function scrubDeep(value: unknown, scrub: (t: string) => string): unknown {
  if (typeof value === "string") return scrub(value);
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, scrub));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [scrub(k), scrubDeep(v, scrub)]),
    );
  return value;
}
