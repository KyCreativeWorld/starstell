/**
 * The activity color key used by every timeline chart. Lost time is red; the
 * other colors come from the palette chosen in the (temporary) dropdown here.
 * Any kind without a fixed color falls back to a neutral gray.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { ACTIVITY_KINDS, type ActivityKind } from '../employees/dayTimeline';
import { setTimelinePalette, TIMELINE_PALETTES, useKindColors, useTimelinePalette } from '../employees/DaySelector';

const KEY_TEXT: Partial<Record<ActivityKind, string>> = {
  focus: 'Uninterrupted work on one task',
  meeting: 'Calls, meetings and check-ins',
  admin: 'Email, data entry and updates',
  lost: 'Waiting, blocked or redoing work',
};

/** The color for a kind, or a neutral gray for kinds outside the key. */
export function useActivityColor() {
  const { theme } = useTheme();
  const colors = useKindColors() as Partial<Record<string, string>>;
  return (kind: string) => colors[kind] ?? theme.colors.mutedText;
}

/** TEMPORARY: lets the palettes be compared on the real charts. Remove once one is chosen. */
function PaletteDropdown() {
  const { theme } = useTheme();
  const c = theme.colors;
  const current = useTimelinePalette();
  const [open, setOpen] = useState(false);
  const swatches = (colors: Record<ActivityKind, string>) => (
    <View style={styles.swatchRow}>
      {ACTIVITY_KINDS.map((k) => (
        <View key={k.key} style={[styles.mini, { backgroundColor: colors[k.key] }]} />
      ))}
    </View>
  );
  return (
    <View style={styles.dropdown}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`Timeline colors: ${current.label}. Change colors`}
        accessibilityState={{ expanded: open }}
        style={[styles.trigger, { borderColor: c.inputBorder, backgroundColor: c.inputBg }]}
      >
        <Text style={[styles.triggerLabel, { color: c.mutedText }]}>Try colors</Text>
        {swatches(current.colors)}
        <Text style={[styles.triggerText, { color: c.text }]}>{current.label}</Text>
        <Text style={{ color: c.mutedText }}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={[styles.menu, { borderColor: c.glassBorder, backgroundColor: c.menu, shadowColor: c.shadow }]}>
          {TIMELINE_PALETTES.map((p) => {
            const selected = p.key === current.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => {
                  setTimelinePalette(p.key);
                  setOpen(false);
                }}
                accessibilityRole="menuitem"
                accessibilityState={{ selected }}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.option,
                  { backgroundColor: selected || pressed || hovered ? c.inputBg : 'transparent' },
                ]}
              >
                {swatches(p.colors)}
                <Text style={[styles.triggerText, { color: c.text }]}>{p.label}</Text>
                {selected ? <Text style={{ color: c.primary, fontWeight: '700' }}>✓</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function ColorKey() {
  const { theme } = useTheme();
  const c = theme.colors;
  const colorOf = useActivityColor();
  const palette = useTimelinePalette();
  return (
    <GlassCard style={[styles.card, styles.raised]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: c.text }]}>What the colors mean</Text>
        <PaletteDropdown />
      </View>
      <View style={styles.grid}>
        {ACTIVITY_KINDS.map((k) => {
          const name = palette.names[k.key] ?? 'Gray';
          const what = KEY_TEXT[k.key];
          return (
            <View key={k.key} style={styles.item} accessible accessibilityLabel={`${name}: ${k.label}`}>
              <View style={[styles.swatch, { backgroundColor: colorOf(k.key) }]} />
              <View style={styles.flex}>
                <Text style={[styles.label, { color: c.text }]}>
                  {k.label}
                  <Text style={[styles.colorName, { color: c.mutedText }]}> · {name}</Text>
                </Text>
                {what ? <Text style={[styles.what, { color: c.mutedText }]}>{what}</Text> : null}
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
  // Lets the open dropdown menu sit over the cards below.
  raised: { zIndex: 10 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, zIndex: 10 },
  title: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, flexGrow: 1, flexBasis: 220 },
  flex: { flex: 1 },
  swatch: { width: 18, height: 18, borderRadius: 5, marginTop: 1 },
  label: { fontFamily: fonts.body, fontSize: 14, fontWeight: '600' },
  colorName: { fontWeight: '400' },
  what: { fontFamily: fonts.body, fontSize: 12.5, marginTop: 1 },
  dropdown: { position: 'relative', zIndex: 10 },
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10 },
  triggerLabel: { fontFamily: fonts.body, fontSize: 12 },
  triggerText: { fontFamily: fonts.body, fontSize: 13, fontWeight: '600' },
  swatchRow: { flexDirection: 'row', gap: 3 },
  mini: { width: 12, height: 12, borderRadius: 3 },
  menu: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: 4,
    minWidth: 240,
    borderWidth: 1,
    borderRadius: 10,
    padding: 6,
    gap: 2,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 8,
  },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8 },
});
