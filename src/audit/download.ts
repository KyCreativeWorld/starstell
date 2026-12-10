/** Browser download fallback for audit results (web only). */
import { Platform } from 'react-native';
import type { DriveFile } from './googleDrive.types';

export const canDownload = Platform.OS === 'web';

/**
 * A report name as a file or folder name: the name as typed, with spaces as
 * underscores ("Q3 Ops Review" → "Q3_Ops_Review"). Only characters that file
 * systems refuse (/ \ : * ? " < > |) are dropped.
 */
export function fileSafeName(name: string): string {
  return (
    name
      .trim()
      .replace(/[/\\:*?"<>|\u0000-\u001f]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 120) || 'report'
  );
}

/** Saves each file through the browser's downloads, named after the report. */
export function downloadFiles(files: DriveFile[], prefix: string): void {
  if (!canDownload) return;
  const safe = fileSafeName(prefix);
  for (const f of files) {
    const url = URL.createObjectURL(new Blob([f.content as BlobPart], { type: f.mimeType }));
    const a = document.createElement('a');
    a.href = url;
    // A bare extension (".pdf") means the prefix is already the whole name.
    a.download = f.name.startsWith('.') ? `${safe}${f.name}` : `${safe}_${f.name}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
