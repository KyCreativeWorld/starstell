import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassButton, GlassCard } from './Glass';

/**
 * Welcome panel shown in place of a page's content when no report is loaded:
 * says what the page will show, and offers the two ways to get a report.
 */
export function NoReportPanel({
  what,
  onUpload,
  onAudit,
}: {
  /** What fills this page in, e.g. "The dashboard fills in from a report." */
  what: string;
  onUpload: () => void;
  onAudit: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <GlassCard style={styles.card}>
      <Text style={[styles.icon, { color: c.primary }]}>✦</Text>
      <Text style={[styles.title, { color: c.text }]}>No report loaded yet</Text>
      <Text style={[styles.body, { color: c.mutedText }]}>
        {what} Upload a consulting report (PDF or Markdown), or run an audit on your company’s data and its report
        loads automatically.
      </Text>
      <View style={styles.actions}>
        <GlassButton label="Upload a report" onPress={onUpload} style={styles.button} />
        <GlassButton label="Start an audit" variant="ghost" onPress={onAudit} style={styles.button} />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24, maxWidth: 560, width: '100%', alignSelf: 'center', marginTop: 24 },
  icon: { fontSize: 30 },
  title: { fontFamily: fonts.display, fontSize: 24, letterSpacing: 0.5, marginTop: 8, textAlign: 'center' },
  body: { fontFamily: fonts.body, fontSize: 14.5, lineHeight: 21, textAlign: 'center', marginTop: 10, maxWidth: 440 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 22 },
  button: { minWidth: 160 },
});
