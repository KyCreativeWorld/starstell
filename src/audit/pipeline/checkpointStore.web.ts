/**
 * Web version of checkpointStore: the paused audit is kept in IndexedDB (it can
 * be several MB, too big for localStorage), in the same database as the report PDF.
 */
import { idbRun as run } from '../../idbFiles';

const KEY = 'audit.checkpoint';

export async function readCheckpoint(): Promise<unknown> {
  try {
    return (await run<unknown>('readonly', (s) => s.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

/** Throws if it couldn't be saved (including when IndexedDB doesn't answer in time). */
export async function writeCheckpoint(value: unknown): Promise<void> {
  await run('readwrite', (s) => s.put(value, KEY));
}

export async function deleteCheckpoint(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY));
  } catch {
    // ignore
  }
}
