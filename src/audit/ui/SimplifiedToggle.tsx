import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { useSimplifiedReport } from '../../settings/simplifiedReport';

/** The "Simplified report" switch on the audit forms. */
export function SimplifiedToggle({ disabled, note }: { disabled?: boolean; note?: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const [on, setOn] = useSimplifiedReport();
  return (
    <View style={styles.row}>
      <View style={styles.text}>
        <Text style={[styles.title, { color: c.text }]}>Simplified report</Text>
        <Text style={[styles.hint, { color: c.mutedText }]}>
          {note ??
            'After each step, the AI checks its own writing and rewrites anything a college student couldn’t easily follow. ' +
              'Numbers and evidence never change. Adds a short check to each step.'}
        </Text>
      </View>
      <Switch
        value={on && !disabled}
        onValueChange={setOn}
        disabled={disabled}
        trackColor={{ true: c.primary, false: c.inputBorder }}
        accessibilityLabel="Simplified report"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6 },
  text: { flex: 1, gap: 3 },
  title: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700' },
  hint: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
});
