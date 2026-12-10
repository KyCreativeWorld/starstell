import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';

/** A row of joined pill buttons where one is chosen (e.g. Full audit | Demo). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  /** Read out by screen readers for the group. */
  label: string;
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.group, { borderColor: c.inputBorder, backgroundColor: c.inputBg }, theme.signature && styles.square]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled }}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.item,
              theme.signature && styles.square,
              { backgroundColor: on ? c.buttonBg : 'transparent', opacity: disabled ? 0.55 : !on && hovered ? 0.75 : 1 },
            ]}
          >
            <Text style={[styles.text, { color: on ? c.buttonText : c.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', borderWidth: 1, borderRadius: 99, padding: 3, gap: 2 },
  item: { borderRadius: 99, paddingVertical: 6, paddingHorizontal: 14 },
  square: { borderRadius: 0 },
  text: { fontFamily: fonts.body, fontSize: 12.5, fontWeight: '700' },
});
