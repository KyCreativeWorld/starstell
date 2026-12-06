import React, { createContext, useContext } from 'react';
import { DEFAULT_THEME, Theme, themes } from './themes';

/** The app has one theme, Light Calm; this context hands it to every component. */
interface ThemeContextValue {
  theme: Theme;
}

const value: ThemeContextValue = { theme: themes[DEFAULT_THEME] };
const ThemeContext = createContext<ThemeContextValue>(value);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
