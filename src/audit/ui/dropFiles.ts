/** iOS/Android: no drag and drop. The web version is in dropFiles.web.ts. */
import type { RefObject } from 'react';
import type { AuditFolder } from '../folderPicker.types';

/** True where files can be dropped onto the page (web only). */
export const dropSupported = false;

/** Reads the dropped files; resolves to null if nothing usable was dropped. */
export type ReadDrop = () => Promise<AuditFolder | null>;

/** No-op on iOS/Android. Returns whether files are being dragged over the target. */
export function useFolderDrop(_ref: RefObject<unknown>, _enabled: boolean, _onDrop: (read: ReadDrop) => void): boolean {
  return false;
}
