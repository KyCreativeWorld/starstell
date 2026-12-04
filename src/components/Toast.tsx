import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';

/**
 * Toasts: a short confirmation that pops up at the bottom of the screen and
 * fades after a few seconds ("Settings saved", "Report exported"). Errors stay
 * inline next to what caused them, so they don't vanish before they're read.
 */
type ShowToast = (message: string) => void;

const ToastContext = createContext<ShowToast>(() => {});

const SHOW_MS = 2800;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<string | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback<ShowToast>(
    (text) => {
      if (timer.current) clearTimeout(timer.current);
      setMessage(text);
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
      timer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 260, useNativeDriver: true }).start(({ finished }) => {
          if (finished) setMessage(null);
        });
      }, SHOW_MS);
    },
    [opacity],
  );
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      {message ? (
        <Animated.View
          pointerEvents="none"
          accessibilityLiveRegion="polite"
          style={[
            styles.toast,
            { bottom: insets.bottom + 24, opacity, backgroundColor: c.text, shadowColor: c.shadow },
          ]}
        >
          <Text style={[styles.text, { color: c.background }]}>{message}</Text>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

/** Shows a toast: `const toast = useToast(); toast('Saved')`. */
export function useToast(): ShowToast {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: 480,
    marginHorizontal: 16,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 10,
    zIndex: 100,
    elevation: 12,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
  },
  text: { fontFamily: fonts.body, fontSize: 13.5, fontWeight: '600', textAlign: 'center' },
});
