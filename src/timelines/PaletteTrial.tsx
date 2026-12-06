/**
 * TEMPORARY: a dropdown in the Timelines header for comparing the candidate
 * timeline palettes on the real charts. Delete this file (and its use in
 * TimelinesScreen) once a palette is chosen.
 */
import React, { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { ACTIVITY_KINDS, type ActivityKind } from '../employees/dayTimeline';
import { setTimelinePalette, TIMELINE_PALETTES, useTimelinePalette } from '../employees/DaySelector';

const MENU_W = 230;

function Swatches({ colors }: { colors: Record<ActivityKind, string> }) {
  return (
    <View style={styles.swatches}>
      {ACTIVITY_KINDS.map((k) => (
        <View key={k.key} style={[styles.swatch, { backgroundColor: colors[k.key] }]} />
      ))}
    </View>
  );
}

export function PaletteTrial() {
  const { theme } = useTheme();
  const c = theme.colors;
  const current = useTimelinePalette();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const ref = useRef<React.ComponentRef<typeof View>>(null);

  const show = () =>
    ref.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x, y, w, h });
      setOpen(true);
    });

  return (
    <>
      <Pressable
        ref={ref}
        onPress={show}
        accessibilityRole="button"
        accessibilityLabel={`Timeline colors: ${current.label}. Change colors`}
        accessibilityState={{ expanded: open }}
        style={[styles.pill, { backgroundColor: c.menu, borderColor: c.glassBorder }]}
      >
        <Text style={[styles.hint, { color: c.mutedText }]}>Try colors</Text>
        <Swatches colors={current.colors} />
        <Text style={[styles.label, { color: c.text }]}>{current.label}</Text>
        <Text style={{ color: c.mutedText }}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close menu" />
        <View
          accessibilityRole="menu"
          style={[
            styles.menu,
            {
              top: anchor.y + anchor.h + 6,
              left: Math.max(8, anchor.x + anchor.w - MENU_W),
              backgroundColor: c.menu,
              borderColor: c.glassBorder,
              shadowColor: c.shadow,
            },
          ]}
        >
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
                <Swatches colors={p.colors} />
                <Text style={[styles.label, styles.flex, { color: c.text }]}>{p.label}</Text>
                {selected ? <Text style={{ color: c.primary, fontWeight: '700' }}>✓</Text> : null}
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 999, paddingVertical: 7, paddingHorizontal: 14 },
  hint: { fontFamily: fonts.body, fontSize: 12 },
  label: { fontFamily: fonts.body, fontSize: 13.5, fontWeight: '600' },
  swatches: { flexDirection: 'row', gap: 3 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  menu: {
    position: 'absolute',
    width: MENU_W,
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
