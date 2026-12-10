import type { ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { withAlpha } from '../../theme/color';

/**
 * Bullet lists in the theme's style. With the slide deck's touches (Deep Teal),
 * items get a → marker and a thin divider between them, as on the deck's KPI
 * lists; otherwise the given default marker and no divider.
 */
export function useListStyle(fallback = '•') {
  const { theme } = useTheme();
  const c = theme.colors;
  const signature = !!theme.signature;
  return {
    marker: signature ? '→' : fallback,
    /** Style for item `index` of `count`: a divider under every item but the last. */
    row: (index: number, count: number): ViewStyle | undefined =>
      signature
        ? {
            paddingVertical: 7,
            borderBottomWidth: index < count - 1 ? 1 : 0,
            borderBottomColor: withAlpha(c.accent, 0.55),
          }
        : undefined,
    markerColor: signature ? c.text : undefined,
  };
}
