/**
 * Finds a normalized company export (the Starstell engine's input format)
 * inside a chosen audit folder, and reads its files as text.
 */
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import type { AuditFile } from '../audit/folderPicker.types';
import type { CompanyFiles } from './ingest';

const NAMES = ['policy.json', 'employees.csv', 'events.jsonl', 'events.csv', 'identities.csv', 'licenses.csv', 'catalog.json'] as const;

/**
 * The engine's files in the folder, or null if the folder isn't in that format.
 * They must sit together in one directory (any depth), next to policy.json.
 */
export function findEngineFiles(files: AuditFile[]): Partial<Record<keyof CompanyFiles, AuditFile>> | null {
  const policies = files.filter((f) => f.name.toLowerCase() === 'policy.json' && !f.path.includes('__MACOSX'));
  if (policies.length !== 1) return null;
  const dir = policies[0].path.slice(0, policies[0].path.length - policies[0].name.length);
  const found: Partial<Record<keyof CompanyFiles, AuditFile>> = {};
  for (const f of files) {
    const lower = f.name.toLowerCase();
    const name = NAMES.find((n) => n === lower);
    if (name && f.path.slice(0, f.path.length - f.name.length) === dir) found[name] = f;
  }
  const hasEvents = !!found['events.jsonl'] !== !!found['events.csv'];
  return found['employees.csv'] && hasEvents ? found : null;
}

async function readText(uri: string): Promise<string> {
  if (Platform.OS === 'web') return (await fetch(uri)).text();
  return new File(uri).text();
}

export async function readEngineFiles(found: Partial<Record<keyof CompanyFiles, AuditFile>>): Promise<CompanyFiles> {
  const out: CompanyFiles = {};
  for (const [name, f] of Object.entries(found) as [keyof CompanyFiles, AuditFile][]) out[name] = await readText(f.uri);
  return out;
}
