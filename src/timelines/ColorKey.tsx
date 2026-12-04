/**
 * The fixed activity color key used by every timeline chart:
 * blue = focused work, orange = meetings, green = admin, yellow = bottlenecks.
 * Any kind without a fixed color falls back to a neutral gray.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { ACTIVITY_KINDS, type ActivityKind } from '../employees/dayTimeline';
import { useKindColors } from '../employees/DaySelector';

const KEY_TEXT: Partial<Record<ActivityKind, { color: string; what: string }>> = {
  focus: { color: 'Blue', what: 'Uninterrupted work on one task' },
  meeting: { color: 'Orange', what: 'Calls, meetings and check-ins' },
  admin: { color: 'Green', what: 'Email, data entry and updates' },
  lost: { color: 'Yellow', what: 'Waiting, blocked or redoing work' },
};

/** The fixed color for a kind, or a neutral gray for kinds outside the key. */
export function useActivityColor() {
  const { theme } = useTheme();
  const colors = useKindColors() as Partial<Record<string, string>>;
  return (kind: string) => colors[kind] ?? theme.colors.mutedText;
}

export function ColorKey() {
  const { theme } = useTheme();
  const c = theme.colors;
  const colorOf = useActivityColor();
  return (
    <GlassCard style={styles.card}>
      <Text style={[styles.title, { color: c.text }]}>What the colors mean</Text>
      <View style={styles.grid}>
        {ACTIVITY_KINDS.map((k) => {
          const t = KEY_TEXT[k.key];
          return (
            <View key={k.key} style={styles.item} accessible accessibilityLabel={`${t?.color ?? 'Gray'}: ${k.label}`}>
              <View style={[styles.swatch, { backgroundColor: colorOf(k.key) }]} />
              <View style={styles.flex}>
                <Text style={[styles.label, { color: c.text }]}>
                  {k.label}
                  <Text style={[styles.colorName, { color: c.mutedText }]}> · {t?.color ?? 'Gray'}</Text>
                </Text>
                {t ? <Text style={[styles.what, { color: c.mutedText }]}>{t.what}</Text> : null}
              </View>
            </View>
          );
        })}
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 18, gap: 12 },
  title: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, flexGrow: 1, flexBasis: 220 },
  flex: { flex: 1 },
  swatch: { width: 18, height: 18, borderRadius: 5, marginTop: 1 },
  label: { fontFamily: fonts.body, fontSize: 14, fontWeight: '600' },
  colorName: { fontWeight: '400' },
  what: { fontFamily: fonts.body, fontSize: 12.5, marginTop: 1 },
});
