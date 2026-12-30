import { Platform } from 'react-native';

export type ThemeName = 'deep_teal' | 'calm_teal' | 'light_calm';

export interface Theme {
  name: ThemeName;
  label: string;
  /** Whether the background is dark (controls status bar + star field). */
  dark: boolean;
  /** Clean, flat surfaces: no glossy reflections on buttons. */
  flat?: boolean;
  /** Strength of the glossy reflection on glass (non-filled) buttons, 0–1. */
  glassReflection: number;
  /**
   * The slide deck's touches: an uppercase label above serif page titles, the
   * last word of a title in italics, and → arrow lists with thin dividers.
   */
  signature?: boolean;
  /** Corner radius of cards, buttons and inputs. */
  radius: { card: number; button: number; input: number };
  /** Categorical chart colors; derived from primary and accent when absent. */
  chartPalette?: string[];
  /** Web font stacks, applied through CSS variables (see fonts below). */
  fontStacks: { body: string; display: string };
  /** Letter spacing for display (serif) titles. */
  displayTracking: number;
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
    /** More opaque glass for large panels (Stella's chat panel). */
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

const TREBUCHET = '"Trebuchet MS", "Lucida Grande", sans-serif';
const DIDOT = 'Didot, "Bodoni 72", "Bodoni MT", Georgia, serif';
const DM_SANS = '"DM Sans", "Helvetica Neue", Arial, sans-serif';
const NEWSREADER = 'Newsreader, Georgia, "Times New Roman", serif';

// Deep Teal: the slide deck's look. A dark teal page, slightly lighter teal
// panels, light-blue and sage highlights, a book serif for titles and a clean
// geometric sans for text. Flat, square-cornered surfaces.
const deepTeal: Theme = {
  name: 'deep_teal',
  label: 'Deep Teal',
  dark: true,
  flat: true,
  glassReflection: 0,
  signature: true,
  radius: { card: 0, button: 0, input: 0 },
  chartPalette: ['#a6daea', '#b0d5cd', '#e3c79f', '#6fa9b8', '#e9f2ef', '#d59a8c'],
  fontStacks: { body: DM_SANS, display: NEWSREADER },
  displayTracking: 0,
  colors: {
    background: '#173c40',
    text: '#f4f8f7',
    mutedText: '#b4c9c8',
    primary: '#a6daea',
    accent: '#b0d5cd',
    glass: '#21494d',
    glassBorder: '#2f5a5e',
    glassHighlight: '#2f5a5e',
    glassSheen: 'none',
    panel: '#21494d',
    menu: '#21494d',
    sidebar: '#11302f',
    sidebarText: '#f4f8f7',
    sidebarMuted: 'rgba(244, 248, 247, 0.7)',
    sidebarActive: 'rgba(176, 213, 205, 0.16)',
    backgroundGlow: 'none',
    inputBg: '#1a4044',
    inputBorder: '#46716f',
    placeholder: '#83a3a2',
    buttonBg: '#a6daea',
    buttonText: '#11302f',
    success: '#b0d5cd',
    danger: '#f0a597',
    good: '#9fd8b3',
    warn: '#ecc98a',
    shadow: '#06181a',
  },
};

// Light Calm: a clean, flat take on Cyan. Cool porcelain page, solid white
// surfaces with hairline borders, and a refined cyan — no frosted glass, sheen,
// reflections or background glows.
const lightCalm: Theme = {
  name: 'light_calm',
  label: 'Light Calm',
  dark: false,
  flat: true,
  glassReflection: 0,
  radius: { card: 12, button: 10, input: 10 },
  fontStacks: { body: TREBUCHET, display: DIDOT },
  displayTracking: 1,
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

// Calm Teal: Light Calm's layout, fonts and light surfaces, with the slide
// deck's colors in place of its cyan: deep teal for the sidebar, buttons, icons
// and links, and the deck's light blue and sage for highlights and charts.
const calmTeal: Theme = {
  ...lightCalm,
  name: 'calm_teal',
  label: 'Calm Teal',
  chartPalette: ['#21494d', '#a6daea', '#b0d5cd', '#4f7f84', '#173c40', '#d3ebe5'],
  colors: {
    ...lightCalm.colors,
    primary: '#21494d',
    accent: '#173c40',
    sidebar: '#173c40',
    sidebarActive: 'rgba(176, 213, 205, 0.2)',
    inputBorder: '#cfdedd',
    buttonBg: '#21494d',
    success: '#21494d',
    shadow: '#173c40',
  },
};

export const themes: Record<ThemeName, Theme> = { deep_teal: deepTeal, calm_teal: calmTeal, light_calm: lightCalm };

/** In the order the Settings menu lists them. */
export const themeList: Theme[] = [deepTeal, calmTeal, lightCalm];

export const DEFAULT_THEME: ThemeName = 'deep_teal';

/**
 * Frosted-glass blur of whatever is behind a translucent surface.
 * Web only (CSS backdrop-filter); native shows the plain translucent fill.
 */
export const frosted = Platform.select<object>({
  web: { backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' },
  default: {},
});

/**
 * Font families for styles. On the web they are CSS variables that the theme
 * sets (applyThemeFonts), so switching themes changes every screen's fonts
 * without rebuilding their style sheets. Native apps use fixed system fonts.
 */
export const fonts = {
  body: Platform.select({
    ios: 'Trebuchet MS',
    web: `var(--font-body, ${TREBUCHET})`,
    default: 'sans-serif',
  }),
  display: Platform.select({
    ios: 'Didot',
    web: `var(--font-display, ${DIDOT})`,
    default: 'serif',
  }),
};

const GOOGLE_FONTS =
  'https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400' +
  '&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400;1,6..72,500&display=swap';

/** Sets the theme's fonts on the page (web), loading DM Sans and Newsreader the first time a theme needs them. */
export function applyThemeFonts(theme: Theme): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--font-body', theme.fontStacks.body);
  root.setProperty('--font-display', theme.fontStacks.display);
  document.documentElement.style.colorScheme = theme.dark ? 'dark' : 'light';
  document.body && (document.body.style.backgroundColor = theme.colors.background);
  if (theme.fontStacks.body === DM_SANS && !document.getElementById('theme-fonts')) {
    const link = document.createElement('link');
    link.id = 'theme-fonts';
    link.rel = 'stylesheet';
    link.href = GOOGLE_FONTS;
    document.head.appendChild(link);
  }
}

/** Square corners, for surfaces drawn as flat panels in a signature theme. */
export const SQUARE = { borderRadius: 0 } as const;
