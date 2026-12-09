/**
 * The "Simplified report" audit setting, shared by the full and demo audit
 * screens (both stay mounted, so one store keeps them in step) and remembered
 * on this device.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { storage, STORAGE_KEYS } from '../storage';

let value = false;
let loaded = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  value = next;
  listeners.forEach((l) => l());
  storage.set(STORAGE_KEYS.simplifiedReport, next ? '1' : '0').catch(() => {});
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** [on, setOn] for the Simplified report setting. */
export function useSimplifiedReport(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => value);
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    storage.get(STORAGE_KEYS.simplifiedReport).then((saved) => {
      if (saved === '1' && !value) {
        value = true;
        listeners.forEach((l) => l());
      }
    });
  }, []);
  return [on, set];
}
