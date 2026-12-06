import { Platform } from 'react-native';

export type ThemeName = 'light_calm';

export interface Theme {
  name: ThemeName;
  label: string;
  /** Whether the background is dark (controls status bar + star field). */
  dark: boolean;
  /** Clean, flat surfaces: no glossy reflections on buttons. */
  flat?: boolean;
  /** Strength of the glossy reflection on glass (non-filled) buttons, 0–1. */
  glassReflection: number;
  colors: {
    background: string;
    text: string;
    mutedText: string;
    primary: string;
    accent: string;
    /** Translucent fill for glassy cards/windows. */
    glass: string;
    glassBorder: string;
    /** Brighter top edge, as if light is catching the rim of the glass. */
    glassHighlight: string;
    /** Diagonal sheen laid over glass windows (CSS gradient). */
    glassSheen: string;
    /** More opaque glass for large panels (chat window). */
    panel: string;
    /** Near-opaque fill for popup menus. */
    menu: string;
    /** Left navigation sidebar. */
    sidebar: string;
    sidebarText: string;
    sidebarMuted: string;
    /** Highlight behind the selected sidebar item. */
    sidebarActive: string;
    /** Soft color glows painted on the page so translucent glass has something to show (CSS gradients). */
    backgroundGlow: string;
    /** Translucent fill for inputs sitting inside a glass card. */
    inputBg: string;
    inputBorder: string;
    placeholder: string;
    /** Primary (filled) button. */
    buttonBg: string;
    buttonText: string;
    success: string;
    danger: string;
    /** Green for good news (recommended, healthy): status badges. */
    good: string;
    /** Amber for caution (deferred, partial): status badges. */
    warn: string;
    shadow: string;
  };
}

// Light Calm: a clean, flat take on Cyan. Cool porcelain page, solid white
// surfaces with hairline borders, and a refined cyan — no frosted glass, sheen,
// reflections or background glows.
const lightCalm: Theme = {
  name: 'light_calm',
  label: 'Light Calm',
  dark: false,
  flat: true,
  glassReflection: 0,
  colors: {
    background: '#f6f8f9',
    text: '#1d2a2f',
    mutedText: '#5f6f75',
    primary: '#1f97ad',
    accent: '#0f6b7c',
    glass: '#ffffff',
    glassBorder: '#e1e8ea',
    glassHighlight: '#e1e8ea',
    glassSheen: 'none',
    panel: '#ffffff',
    menu: '#ffffff',
    sidebar: '#0f6b7c',
    sidebarText: '#ffffff',
    sidebarMuted: 'rgba(255, 255, 255, 0.7)',
    sidebarActive: 'rgba(255, 255, 255, 0.14)',
    backgroundGlow: 'none',
    inputBg: '#f6f8f9',
    inputBorder: '#d5e0e3',
    placeholder: '#94a3a8',
    // Deep cyan so button labels stay crisp and readable.
    buttonBg: '#0f6b7c',
    buttonText: '#ffffff',
    success: '#0f6b7c',
    danger: '#b0453f',
    good: '#2f7d4f',
    warn: '#9a6110',
    shadow: '#16343b',
  },
};

/** Light Calm is the app's only theme. */
export const themes: Record<ThemeName, Theme> = { light_calm: lightCalm };

export const DEFAULT_THEME: ThemeName = 'light_calm';

/**
 * Frosted-glass blur of whatever is behind a translucent surface.
 * Web only (CSS backdrop-filter); native shows the plain translucent fill.
 */
export const frosted = Platform.select<object>({
  web: { backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' },
  default: {},
});

// Style guide font is Trebuchet. It ships with iOS/macOS/Windows; Android falls back to sans-serif.
export const fonts = {
  body: Platform.select({
    ios: 'Trebuchet MS',
    web: '"Trebuchet MS", "Lucida Grande", sans-serif',
    default: 'sans-serif',
  }),
  // High-contrast serif to echo the STARSTELL wordmark.
  display: Platform.select({
    ios: 'Didot',
    web: 'Didot, "Bodoni 72", "Bodoni MT", Georgia, serif',
    default: 'serif',
  }),
};
