/**
 * Keeps the paused audit on the device so it survives the app closing or the
 * device restarting. iOS/Android: a JSON file in the app's documents folder.
 * (Web: see checkpointStore.web.ts.)
 */
import { File, Paths } from 'expo-file-system';

const NATIVE_FILE = 'starstell-audit-checkpoint.json';

export async function readCheckpoint(): Promise<unknown> {
  try {
    const f = new File(Paths.document, NATIVE_FILE);
    return f.exists ? JSON.parse(await f.text()) : null;
  } catch {
    return null;
  }
}

/** Throws if it couldn't be saved. */
export async function writeCheckpoint(value: unknown): Promise<void> {
  const f = new File(Paths.document, NATIVE_FILE);
  if (!f.exists) f.create();
  await f.write(JSON.stringify(value));
}

export async function deleteCheckpoint(): Promise<void> {
  try {
    const f = new File(Paths.document, NATIVE_FILE);
    if (f.exists) f.delete();
  } catch {
    // ignore
  }
}
