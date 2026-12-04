/**
 * Picking a report (PDF or Markdown), reading it, and remembering the result.
 * The file itself is never uploaded anywhere (only an off-layout report's text
 * goes to the AI, to map it); only the parsed data is saved
 * (localStorage on web, a JSON file in the app's documents folder on iOS/Android).
 */
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { ReportParseError } from './parseReport';
import { clearPdf } from './pdfStore';
import { type ImportedReport, importReport } from './importReport';
import type { ModelClient } from '../audit/pipeline/modelClient';
import type { Report } from './types';

const WEB_KEY = 'starstell.report';
const NATIVE_FILE = 'starstell-report.json';
const MAX_BYTES = 40 * 1024 * 1024;

export { ReportParseError };

/**
 * Opens the system file picker and reads the chosen report: a PDF or a
 * Markdown (.md) file. Resolves to null if the user cancels. With a model
 * client, a report in another layout is mapped into the Starstell layout by AI.
 */
export async function pickAndParseReport(
  onReading?: (message?: string) => void,
  client?: ModelClient | null,
): Promise<ImportedReport | null> {
  const result = await DocumentPicker.getDocumentAsync({
    // Browsers match .md by extension (its MIME type is often blank); iOS and Android use MIME types.
    type:
      Platform.OS === 'web'
        ? ['application/pdf', '.pdf', 'text/markdown', '.md', '.markdown']
        : ['application/pdf', 'text/markdown', 'text/x-markdown', 'text/plain'],
    copyToCacheDirectory: true,
    multiple: false,
    base64: false,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  if (asset.size && asset.size > MAX_BYTES) {
    throw new ReportParseError('That file is larger than 40 MB. Export a smaller copy and try again.');
  }
  const isPdf = /\.pdf$/i.test(asset.name) || asset.mimeType === 'application/pdf';
  const isMarkdown = /\.(md|markdown|txt)$/i.test(asset.name) || /markdown/.test(asset.mimeType ?? '');
  if (!isPdf && !isMarkdown) throw new ReportParseError('Choose a PDF or a Markdown (.md) file.');

  onReading?.();
  const bytes = await readBytes(asset);
  // Let the "Reading…" state paint before the synchronous parse.
  await new Promise((r) => setTimeout(r, 30));
  return importReport(
    isPdf
      ? { kind: 'pdf', bytes, fileName: asset.name }
      : { kind: 'markdown', text: new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''), fileName: asset.name },
    { client, onProgress: onReading },
  );
}

async function readBytes(asset: DocumentPicker.DocumentPickerAsset): Promise<Uint8Array> {
  try {
    if (Platform.OS === 'web') {
      if (asset.file) return new Uint8Array(await asset.file.arrayBuffer());
      const res = await fetch(asset.uri);
      return new Uint8Array(await res.arrayBuffer());
    }
    return await new File(asset.uri).bytes();
  } catch {
    throw new ReportParseError("Couldn't open that file. Try choosing it again.");
  }
}

export async function loadSavedReport(): Promise<Report | null> {
  try {
    let json: string | null = null;
    if (Platform.OS === 'web') json = globalThis.localStorage?.getItem(WEB_KEY) ?? null;
    else {
      const f = new File(Paths.document, NATIVE_FILE);
      if (f.exists) json = await f.text();
    }
    if (!json) return null;
    const parsed = JSON.parse(json);
    return isReport(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** A report kept in the recent-reports list, for the top bar's switcher. */
export interface HistoryEntry {
  id: string;
  label: string;
  /** When it was loaded, ISO. */
  loadedAt: string;
  report: Report;
}

const WEB_HISTORY_KEY = 'starstell.reportHistory';
const NATIVE_HISTORY_FILE = 'starstell-report-history.json';
export const HISTORY_LIMIT = 8;

export const reportId = (r: Report) => `${r.importedAt}|${r.fileName}`;
export const reportLabel = (r: Report) =>
  r.client ?? r.title ?? r.fileName.replace(/\.(pdf|md|markdown)$/i, '');

export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    let json: string | null = null;
    if (Platform.OS === 'web') json = globalThis.localStorage?.getItem(WEB_HISTORY_KEY) ?? null;
    else {
      const f = new File(Paths.document, NATIVE_HISTORY_FILE);
      if (f.exists) json = await f.text();
    }
    const list = json ? JSON.parse(json) : [];
    return Array.isArray(list) ? list.filter((e) => e && typeof e.id === 'string' && isReport(e.report)) : [];
  } catch {
    return [];
  }
}

/** Saves the list, dropping the oldest entries if storage is full. */
export async function saveHistory(entries: HistoryEntry[]): Promise<HistoryEntry[]> {
  let list = entries.slice(0, HISTORY_LIMIT);
  while (list.length) {
    try {
      const json = JSON.stringify(list);
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(WEB_HISTORY_KEY, json);
      else {
        const f = new File(Paths.document, NATIVE_HISTORY_FILE);
        if (!f.exists) f.create();
        await f.write(json);
      }
      return list;
    } catch {
      list = list.slice(0, -1);
    }
  }
  return list;
}

export async function saveReport(report: Report): Promise<void> {
  const json = JSON.stringify(report);
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(WEB_KEY, json);
    else {
      const f = new File(Paths.document, NATIVE_FILE);
      if (!f.exists) f.create();
      await f.write(json);
    }
  } catch {
    // Not fatal: the report still shows for this session.
  }
}

export async function clearSavedReport(): Promise<void> {
  await clearPdf();
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.removeItem(WEB_KEY);
    else {
      const f = new File(Paths.document, NATIVE_FILE);
      if (f.exists) f.delete();
    }
  } catch {
    // ignore
  }
}

/** Light shape check so stale or corrupt saved data can't crash the app. */
function isReport(v: unknown): v is Report {
  const r = v as Report;
  return (
    !!r &&
    r.version === 1 &&
    Array.isArray(r.teams) &&
    Array.isArray(r.bottlenecks) &&
    r.teams.every((t) => typeof t?.id === 'string' && typeof t?.name === 'string' && Array.isArray(t.bottleneckIds)) &&
    r.bottlenecks.every(
      (b) =>
        typeof b?.id === 'string' &&
        typeof b?.name === 'string' &&
        Array.isArray(b.teamIds) &&
        Array.isArray(b.options) &&
        Array.isArray(b.rootCauses) &&
        Array.isArray(b.impact),
    )
  );
}
