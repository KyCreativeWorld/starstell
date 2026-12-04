/**
 * While an audit runs: keeps the device from going to sleep, and on the web
 * asks before the tab is closed or reloaded (the audit pauses if it is, and can
 * be resumed from New audit).
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const TAG = 'starstell-audit';

export function useRunGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const keepAwake = () => activateKeepAwakeAsync(TAG).catch(() => {});
    void keepAwake();
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      return () => void deactivateKeepAwake(TAG).catch(() => {});
    }
    // Browsers drop the wake lock when the tab is hidden; take it again when the tab is back.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void keepAwake();
    };
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('beforeunload', warn);
      void deactivateKeepAwake(TAG).catch(() => {});
    };
  }, [active]);
}
