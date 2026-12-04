/**
 * Web drag and drop: dropping a folder or files onto an element gives the same
 * AuditFolder the folder picker does (paths inside the folder, blob URLs).
 * Dropped folders are walked with webkitGetAsEntry, including subfolders.
 */
import { type RefObject, useEffect, useRef, useState } from 'react';
import { type AuditFile, type AuditFolder, FolderPickError, MAX_AUDIT_FILES } from '../folderPicker.types';

export const dropSupported = true;

export type ReadDrop = () => Promise<AuditFolder | null>;

/**
 * Listens for files dropped on `ref`'s element. `onDrop` gets a function that
 * reads them (the drop's item list is captured synchronously, as browsers require).
 * Returns whether files are being dragged over the element.
 */
export function useFolderDrop(ref: RefObject<unknown>, enabled: boolean, onDrop: (read: ReadDrop) => void): boolean {
  const [over, setOver] = useState(false);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  }, [onDrop]);

  useEffect(() => {
    const el = ref.current as HTMLElement | null;
    if (!enabled || !el || typeof el.addEventListener !== 'function') return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth += 1;
      setOver(true);
    };
    const dragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      onDropRef.current(captureDrop(e.dataTransfer));
    };
    el.addEventListener('dragenter', enter);
    el.addEventListener('dragover', dragOver);
    el.addEventListener('dragleave', leave);
    el.addEventListener('drop', drop);
    return () => {
      el.removeEventListener('dragenter', enter);
      el.removeEventListener('dragover', dragOver);
      el.removeEventListener('dragleave', leave);
      el.removeEventListener('drop', drop);
      setOver(false);
    };
  }, [ref, enabled]);

  return over;
}

/** Captures what was dropped now, and returns a function that reads it into an AuditFolder. */
function captureDrop(dt: DataTransfer): ReadDrop {
  const entries = Array.from(dt.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => !!entry);
  const plainFiles = Array.from(dt.files ?? []);

  return async () => {
    const found: { file: File; path: string }[] = [];
    let name = 'Dropped files';
    try {
      if (entries.length) {
        if (entries.length === 1 && entries[0].isDirectory) {
          // One folder: paths are relative to it, like the folder picker's.
          name = entries[0].name;
          await walkDir(entries[0] as FileSystemDirectoryEntry, '', found);
        } else {
          for (const entry of entries) await walk(entry, '', found);
        }
      } else {
        for (const f of plainFiles) if (!f.name.startsWith('.')) found.push({ file: f, path: f.name });
      }
    } catch {
      throw new FolderPickError("Couldn't read the dropped files. Try again, or choose the folder instead.");
    }
    if (!entries.length && !plainFiles.length) return null;
    const files: AuditFile[] = found.slice(0, MAX_AUDIT_FILES).map(({ file, path }) => ({
      path,
      name: file.name,
      size: file.size,
      uri: URL.createObjectURL(file),
    }));
    return { name, files };
  };
}

async function walk(entry: FileSystemEntry, prefix: string, out: { file: File; path: string }[]) {
  if (out.length >= MAX_AUDIT_FILES || entry.name.startsWith('.')) return; // skip hidden/system files
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ file, path: prefix + entry.name });
  } else if (entry.isDirectory) {
    await walkDir(entry as FileSystemDirectoryEntry, `${prefix}${entry.name}/`, out);
  }
}

/** Lists a folder's contents; readEntries returns them in batches until an empty one. */
async function walkDir(dir: FileSystemDirectoryEntry, prefix: string, out: { file: File; path: string }[]) {
  const reader = dir.createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return;
    for (const child of batch) {
      if (out.length >= MAX_AUDIT_FILES) return;
      await walk(child, prefix, out);
    }
  }
}
