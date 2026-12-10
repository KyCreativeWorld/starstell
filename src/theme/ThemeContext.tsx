import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { applyThemeFonts, DEFAULT_THEME, Theme, ThemeName, themes } from './themes';
import { storage, STORAGE_KEYS } from '../storage';

interface ThemeContextValue {
  theme: Theme;
  setThemeName: (name: ThemeName) => void;
}

// Set before the first render, so the page doesn't flash the fallback fonts.
applyThemeFonts(themes[DEFAULT_THEME]);

const ThemeContext = createContext<ThemeContextValue>({ theme: themes[DEFAULT_THEME], setThemeName: () => {} });

/** The chosen theme (Settings → Appearance), remembered on this device. Deep Teal is the default. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeName, setThemeNameState] = useState<ThemeName>(DEFAULT_THEME);

  useEffect(() => {
    storage.get(STORAGE_KEYS.theme).then((saved) => {
      if (saved && Object.prototype.hasOwnProperty.call(themes, saved)) setThemeNameState(saved as ThemeName);
    });
  }, []);

  useEffect(() => applyThemeFonts(themes[themeName]), [themeName]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: themes[themeName],
      setThemeName: (name) => {
        setThemeNameState(name);
        storage.set(STORAGE_KEYS.theme, name);
      },
    }),
    [themeName],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
