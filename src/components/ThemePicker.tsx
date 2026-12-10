import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts, themeList, type Theme } from '../theme/themes';

/** Settings dropdown for the app's theme: shows the current one, and opens a list of all of them below it. */
export function ThemePicker() {
  const { theme, setThemeName } = useTheme();
  const c = theme.colors;
  const [open, setOpen] = useState(false);

  return (
    <View>
      <Text style={[styles.label, { color: c.text }]}>Theme</Text>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`Theme: ${theme.label}. ${open ? 'Close' : 'Open'} the list of themes.`}
        accessibilityState={{ expanded: open }}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.trigger,
          { borderRadius: theme.radius.input, backgroundColor: c.inputBg, borderColor: open || hovered ? c.primary : c.inputBorder },
        ]}
      >
        <Swatch theme={theme} />
        <Text style={[styles.optionText, { color: c.text }]}>{theme.label}</Text>
        <Text style={[styles.caret, { color: c.mutedText }]}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View
          accessibilityRole="menu"
          style={[styles.menu, { borderRadius: theme.radius.input, backgroundColor: c.menu, borderColor: c.inputBorder }]}
        >
          {themeList.map((t) => {
            const selected = t.name === theme.name;
            return (
              <Pressable
                key={t.name}
                onPress={() => {
                  setThemeName(t.name);
                  setOpen(false);
                }}
                accessibilityRole="menuitem"
                accessibilityState={{ selected }}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.option,
                  { backgroundColor: selected || hovered ? c.inputBg : 'transparent' },
                ]}
              >
                <Swatch theme={t} />
                <Text style={[styles.optionText, { color: c.text }]}>{t.label}</Text>
                {selected ? <Text style={[styles.check, { color: c.primary }]}>✓</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** A theme's page color with its highlight colors on it. */
function Swatch({ theme: t }: { theme: Theme }) {
  return (
    <View style={[styles.swatch, { backgroundColor: t.colors.background, borderColor: t.colors.glassBorder }]}>
      <View style={[styles.dot, { backgroundColor: t.colors.primary }]} />
      <View style={[styles.dot, { backgroundColor: t.colors.accent }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: fonts.body, fontSize: 14, fontWeight: '600', marginBottom: 6 },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  menu: { borderWidth: 1, marginTop: 6, paddingVertical: 4, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12 },
  optionText: { flex: 1, fontFamily: fonts.body, fontSize: 15 },
  caret: { fontSize: 13 },
  check: { fontSize: 15, fontWeight: '700' },
  swatch: { flexDirection: 'row', gap: 3, padding: 4, borderWidth: 1, borderRadius: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
