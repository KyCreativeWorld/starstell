/**
 * Lets a full audit survive the app closing, the browser tab being shut, or the
 * computer sleeping or shutting down.
 *
 * Every AI reply is saved on this device as soon as it arrives, keyed by a hash
 * of the exact prompt. Resuming runs the pipeline again from the start over the
 * same files: the pipeline is deterministic given the same data and replies, so
 * each prompt it already sent is answered instantly from the saved replies, and
 * only the unanswered prompts go to the AI. Nothing about the pipeline itself
 * has to be saved or restored.
 *
 * The saved replies include Step 1's identity replies (real names and emails),
 * so the checkpoint stays on this device only and is deleted when the audit
 * finishes or the user discards it. The API key is never in it.
 */
import type { AuditFile } from '../folderPicker.types';
import type { DriveFolder } from '../googleDrive.types';
import { deleteCheckpoint, readCheckpoint, writeCheckpoint } from './checkpointStore';
import { type CallArgs, type ModelClient, type ModelReply, TemporaryError } from './modelClient';

export interface AuditCheckpoint {
  version: 1;
  auditName: string;
  /** ISO time the audit was first started. */
  startedAt: string;
  /** ISO time of the last save. */
  updatedAt: string;
  /** Provider id and model the replies came from; a different model can't reuse them. */
  provider: string;
  providerLabel: string;
  model: string;
  /** The data folder: its name, file count and a fingerprint of its paths and sizes. */
  folderName: string;
  fileCount: number;
  fingerprint: string;
  /** The "Simplified report" setting the audit started with; a resumed audit keeps it. */
  simplified?: boolean;
  /** Where the run was, e.g. "Phase 2 · Step 4". */
  lastStep?: string;
  /** Why it stopped, when it stopped on an error. */
  stoppedBecause?: string;
  /** Prompt key → the AI's reply. */
  replies: Record<string, ModelReply>;
  /** The run's Google Drive folder, and which of its phases are already saved there. */
  driveFolder?: DriveFolder;
  savedToDrive: string[];
}

/** 64-bit string hash (cyrb53-style, two lanes), as 16 hex characters. */
function hash(text: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** A key for one exact prompt: same model, instructions and data give the same key. */
export function promptKey(client: ModelClient, args: CallArgs): string {
  const text = [client.provider.id, client.model, args.format ?? 'json', args.system, ...args.blocks].join('\u0001');
  return `${hash(text, 1)}${hash(text, 2)}-${text.length}`;
}

/** Identifies a folder's contents by its file paths and sizes. */
export function folderFingerprint(files: AuditFile[]): string {
  const list = files
    .map((f) => `${f.path}\u0000${f.size}`)
    .sort()
    .join('\u0001');
  return `${hash(list, 1)}-${files.length}`;
}

export function newCheckpoint(o: {
  auditName: string;
  startedAt: Date;
  client: ModelClient;
  folderName: string;
  files: AuditFile[];
  simplified?: boolean;
}): AuditCheckpoint {
  return {
    version: 1,
    auditName: o.auditName,
    startedAt: o.startedAt.toISOString(),
    updatedAt: new Date().toISOString(),
    provider: o.client.provider.id,
    providerLabel: o.client.provider.label,
    model: o.client.model,
    folderName: o.folderName,
    fileCount: o.files.length,
    fingerprint: folderFingerprint(o.files),
    simplified: o.simplified || undefined,
    replies: {},
    savedToDrive: [],
  };
}

export async function loadCheckpoint(): Promise<AuditCheckpoint | null> {
  const cp = (await readCheckpoint()) as AuditCheckpoint | null;
  return cp && cp.version === 1 && typeof cp.replies === 'object' && cp.auditName ? cp : null;
}

let writing: Promise<unknown> = Promise.resolve();

/** Saves the checkpoint (one write at a time). Resolves to false if it couldn't be saved. */
export function saveCheckpoint(cp: AuditCheckpoint): Promise<boolean> {
  const next = writing.then(async () => {
    cp.updatedAt = new Date().toISOString();
    try {
      await writeCheckpoint(cp);
      return true;
    } catch {
      return false;
    }
  });
  writing = next;
  return next;
}

export async function clearCheckpoint(): Promise<void> {
  await writing;
  await deleteCheckpoint();
}

const copy = (reply: ModelReply): ModelReply => JSON.parse(JSON.stringify(reply));

/** How many times one prompt is retried after a temporary failure while online (about 15 minutes in all). */
const MAX_TEMPORARY_RETRIES = 18;

const isOffline = () => typeof navigator !== 'undefined' && (navigator as { onLine?: boolean }).onLine === false;

function wait(ms: number, signal?: AbortSignal, untilOnline = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      if (untilOnline && typeof window !== 'undefined') window.removeEventListener('online', done);
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    const abort = () => {
      clearTimeout(timer);
      if (untilOnline && typeof window !== 'undefined') window.removeEventListener('online', done);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(done, ms);
    if (untilOnline && typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', done);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort);
  });
}

/**
 * Wraps the model client for a resumable run:
 * - a prompt already answered in this run is answered from the checkpoint;
 * - each new reply is saved to the checkpoint before the pipeline goes on;
 * - a dropped connection or a busy provider pauses the run (onWaiting says why)
 *   and tries again, instead of stopping the audit. While the device is offline
 *   it waits for the connection to come back, however long that takes.
 */
export function resumableClient(
  client: ModelClient,
  cp: AuditCheckpoint,
  opts: { onWaiting: (message: string | null) => void; onSaved?: (ok: boolean) => void },
): ModelClient {
  return {
    provider: client.provider,
    model: client.model,
    async call(args) {
      const key = promptKey(client, args);
      // Copies both ways: the pipeline may add to a reply's JSON, and the saved reply must stay as the AI sent it.
      const saved = cp.replies[key];
      if (saved) return copy(saved);
      let retries = 0;
      for (;;) {
        try {
          const reply = await client.call(args);
          opts.onWaiting(null);
          cp.replies[key] = copy(reply);
          const ok = await saveCheckpoint(cp);
          opts.onSaved?.(ok);
          return reply;
        } catch (e) {
          if (args.signal?.aborted || !(e instanceof TemporaryError)) throw e;
          if (isOffline()) {
            opts.onWaiting('No internet connection. The audit continues when the connection is back.');
            // Checks again every 30 seconds in case the "online" event is missed.
            await wait(30_000, args.signal, true);
            continue;
          }
          if (++retries > MAX_TEMPORARY_RETRIES) throw e;
          const seconds = Math.min(60, 5 * 2 ** (retries - 1));
          opts.onWaiting(
            // The reason says which side the problem is on: the request going silent, the reply cut off, or the network.
            `${e.kind === 'connection' ? `Lost the connection to ${client.provider.label}` : `${client.provider.label} is busy`}: ` +
              `${e.message.replace(/\s+$/, '')} Trying again in ${seconds} seconds (attempt ${retries + 1} of ${MAX_TEMPORARY_RETRIES + 1})…`,
          );
          await wait(seconds * 1000, args.signal);
        }
      }
    },
  };
}
