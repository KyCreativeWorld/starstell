import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useListStyle } from '../../components/ui/listStyle';
import { fonts } from '../../theme/themes';

const LIMITS = [
  'It needs a prepared export: policy.json, employees.csv and events.jsonl or events.csv, in one folder. It can’t read raw calendar, chat or timesheet exports.',
  'It reads only those files (and identities.csv, licenses.csv and catalog.json if present). Anything else in the folder is ignored.',
  'It measures only the workflows policy.json defines, using the wages and costs set there.',
  'It prices fixes only from products listed in catalog.json. Without a matching entry, a fix is named but has no cost or savings.',
  'The report’s wording is fixed, with no written analysis, so the Simplified report setting doesn’t apply.',
];

/** Shown when the full audit is set to the Starstell engine: what it can't do, and what it's good for. */
export function EngineLimitsCard({ status }: { status?: { tone: 'ok' | 'warn'; text: string } | null }) {
  const { theme } = useTheme();
  const list = useListStyle();
  const c = theme.colors;
  return (
    <View style={[styles.card, { borderColor: c.inputBorder, backgroundColor: c.inputBg }]}>
      <Text style={[styles.title, { color: c.text }]}>What the engine can{'’'}t do</Text>
      {LIMITS.map((l, i) => (
        <View key={l} style={[styles.row, list.row(i, LIMITS.length)]}>
          <Text style={[styles.text, { color: list.markerColor ?? c.mutedText }]}>{list.marker}</Text>
          <Text style={[styles.text, styles.flex, { color: c.mutedText }]}>{l}</Text>
        </View>
      ))}
      <Text style={[styles.text, styles.good, { color: c.text }]}>
        What it does well: the same data always gives the same numbers, it runs on this device, and it needs no AI key.
      </Text>
      {status ? (
        <Text style={[styles.text, styles.status, { color: status.tone === 'warn' ? c.danger : c.success }]} accessibilityLiveRegion="polite">
          {status.text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4, marginTop: 10 },
  title: { fontFamily: fonts.body, fontSize: 13.5, fontWeight: '700', marginBottom: 2 },
  row: { flexDirection: 'row', gap: 6 },
  flex: { flex: 1 },
  text: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  good: { marginTop: 6 },
  status: { marginTop: 6, fontWeight: '700' },
});
