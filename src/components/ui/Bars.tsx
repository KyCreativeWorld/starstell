import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { tint } from './Badge';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A thin rounded bar filled to `value` (0–1). */
export function ProgressBar({
  value,
  color,
  height = 6,
  label,
}: {
  value: number;
  /** Fill color; defaults to the theme's primary. */
  color?: string;
  height?: number;
  /** Read out by screen readers, e.g. "3 of 5 steps done". */
  label?: string;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const v = Number.isFinite(value) ? clamp(value, 0, 1) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: c.inputBg }]}
    >
      <View style={{ width: `${v * 100}%`, height, borderRadius: height / 2, backgroundColor: color ?? c.primary }} />
    </View>
  );
}

/**
 * A low–high range on a shared scale: a translucent span from low to high,
 * a dot at the base case, and a line at zero when zero is on the scale.
 * Several bars with the same `min`/`max` line up for comparison.
 */
export function RangeBar({
  low,
  base,
  high,
  min,
  max,
  color,
  format = (n) => String(Math.round(n)),
  lowLabel = 'Low',
  highLabel = 'High',
  footer,
}: {
  low: number;
  base: number;
  high: number;
  /** The scale's ends; default to this bar's own range (and zero). */
  min?: number;
  max?: number;
  color?: string;
  format?: (n: number) => string;
  lowLabel?: string;
  highLabel?: string;
  /** Shown between the low and high labels (e.g. "Payback: 6 mo"). */
  footer?: string;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const lo = min ?? Math.min(low, 0);
  const hi = max ?? Math.max(high, 0);
  const span = Math.max(hi - lo, 1e-9);
  const pos = (v: number) => clamp(((v - lo) / span) * 100, 2, 98);
  const col = color ?? (base < 0 ? c.danger : c.accent);
  const left = pos(Math.min(low, high));
  const right = pos(Math.max(low, high));
  const zeroShown = lo < 0 && hi > 0;

  return (
    <View
      accessible
      accessibilityLabel={`${lowLabel} ${format(low)}, base ${format(base)}, ${highLabel} ${format(high)}`}
    >
      <View style={[styles.rangeTrack, { backgroundColor: c.inputBg }]}>
        {zeroShown ? <View style={[styles.zero, { left: `${pos(0)}%`, backgroundColor: c.mutedText }]} /> : null}
        <View style={[styles.span, { left: `${left}%`, width: `${Math.max(2, right - left)}%`, backgroundColor: tint(col, 0.45) }]} />
        <View
          style={[
            styles.dot,
            { left: `${pos(base)}%`, backgroundColor: col, borderColor: theme.dark ? c.background : '#ffffff', shadowColor: c.shadow },
          ]}
        />
      </View>
      <View style={styles.ends}>
        <Text style={[styles.endText, { color: c.mutedText }]}>
          {lowLabel}: {format(low)}
        </Text>
        {footer ? <Text style={[styles.endText, { color: c.mutedText }]}>{footer}</Text> : null}
        <Text style={[styles.endText, { color: c.mutedText }]}>
          {highLabel}: {format(high)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: '100%', overflow: 'hidden' },
  rangeTrack: { position: 'relative', height: 26, borderRadius: 8, marginVertical: 6 },
  zero: { position: 'absolute', top: 0, bottom: 0, width: 1.5, opacity: 0.6 },
  span: { position: 'absolute', top: 8, height: 10, borderRadius: 99 },
  dot: {
    position: 'absolute',
    top: 5,
    width: 16,
    height: 16,
    marginLeft: -8,
    borderRadius: 8,
    borderWidth: 2,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  ends: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  endText: { fontFamily: fonts.body, fontSize: 11 },
});
