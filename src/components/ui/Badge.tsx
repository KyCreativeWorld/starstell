import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';

/**
 * Colored pill badges:
 * green = recommended or healthy, red = vetoed or overloaded,
 * amber = deferred or partial, teal = information, muted = neutral.
 */
export type BadgeTone = 'green' | 'red' | 'amber' | 'teal' | 'muted';

/** A theme color with transparency, for badge and chip backgrounds. */
export function tint(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${hex}${a}`;
}

/** Picks a tone from status words, for statuses that come from a report as text. */
export function toneFor(status: string | undefined): BadgeTone {
  const s = (status ?? '').toLowerCase();
  if (/veto|overload|fail|block|high risk|critical|reject/.test(s)) return 'red';
  if (/defer|partial|medium|moderate|caution|pending|review/.test(s)) return 'amber';
  if (/recommend|healthy|approv|pass|done|low risk|high feasib|ready|ok\b/.test(s)) return 'green';
  if (!s) return 'muted';
  return 'teal';
}

export function Badge({ label, tone = 'teal' }: { label: string; tone?: BadgeTone }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const fg = { green: c.good, red: c.danger, amber: c.warn, teal: c.accent, muted: c.mutedText }[tone];
  const alpha = theme.dark ? 0.2 : 0.13;
  return (
    <View
      style={[
        styles.badge,
        tone === 'muted'
          ? { backgroundColor: c.inputBg, borderColor: c.inputBorder }
          : { backgroundColor: tint(fg, alpha), borderColor: 'transparent' },
      ]}
    >
      <Text numberOfLines={1} style={[styles.text, { color: fg }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', borderRadius: 99, borderWidth: 1, paddingVertical: 2, paddingHorizontal: 9 },
  text: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
});
