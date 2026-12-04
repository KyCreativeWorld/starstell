import React from 'react';
import { type StyleProp, StyleSheet, Text, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { GlassCard } from '../Glass';

/**
 * A headline number: small UPPERCASE label, big display-font value and a
 * colored one-line hint. A missing value reads "Not available".
 */
export function KpiTile({
  label,
  value,
  hint,
  hintTone = 'primary',
  style,
}: {
  label: string;
  value: string | undefined;
  hint?: string;
  /** Color of the hint: primary (default), good news, or a warning. */
  hintTone?: 'primary' | 'good' | 'danger' | 'muted';
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const hintColor = { primary: c.primary, good: c.good, danger: c.danger, muted: c.mutedText }[hintTone];
  const missing = value === undefined || value === '';
  return (
    <GlassCard style={[styles.tile, style]}>
      <Text numberOfLines={1} style={[styles.label, { color: c.mutedText }]}>
        {label}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.value, missing ? [styles.missing, { color: c.mutedText }] : { color: c.text }]}
      >
        {missing ? 'Not available' : value}
      </Text>
      {hint ? (
        <Text numberOfLines={1} style={[styles.hint, { color: hintColor }]}>
          {hint}
        </Text>
      ) : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  tile: { paddingVertical: 18, paddingHorizontal: 20, flexGrow: 1, flexBasis: 200, minWidth: 0 },
  label: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase', marginBottom: 8 },
  value: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, marginBottom: 5 },
  missing: { fontFamily: fonts.body, fontSize: 18, lineHeight: 34 },
  hint: { fontFamily: fonts.body, fontSize: 12, fontWeight: '600' },
});
