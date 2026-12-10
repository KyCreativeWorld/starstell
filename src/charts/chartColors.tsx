/** Chart colors from the theme, and the plain horizontal bar the charts share. */
import React, { useMemo } from 'react';
import { View, type DimensionValue } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { shade, tint } from '../theme/color';

export interface ChartColors {
  /** Main mark color. */
  primary: string;
  /** Second series (e.g. costs next to savings). */
  secondary: string;
  /** Categorical colors for pie slices and legends. */
  palette: string[];
  /** Empty part of a bar. */
  track: string;
  grid: string;
}

export function useChartColors(): ChartColors {
  const { theme } = useTheme();
  const c = theme.colors;
  return useMemo(
    () => ({
      primary: c.primary,
      secondary: tint(c.accent, 0.55),
      palette: theme.chartPalette ?? [c.primary, c.accent, tint(c.primary, 0.45), shade(c.accent, 0.35), tint(c.accent, 0.6), shade(c.primary, 0.5)],
      track: c.inputBg,
      grid: c.glassBorder,
    }),
    [c, theme.chartPalette],
  );
}

/** One horizontal bar. */
export function ChartBar({ width, height, color }: { width: DimensionValue; height: number; color: string; seed?: number }) {
  return <View style={{ width, height, borderRadius: Math.min(4, height / 2), backgroundColor: color, overflow: 'hidden' }} />;
}
