/**
 * Shown above a page's numbers when the loaded report's figures are estimates
 * scaled up from a sample (the demo audit). It says what the estimate assumes
 * and points to the full audit, which measures every employee.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { useReport } from '../report/ReportContext';
import { GlassButton } from './Glass';
import { Badge, tint } from './ui/Badge';

export function EstimateBanner({ onFullAudit }: { onFullAudit?: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const basis = report?.estimateBasis;
  if (!basis) return null;
  const text = basis.replace(/^estimate basis:\s*/i, '');
  return (
    <View
      accessibilityRole="summary"
      style={[styles.box, { borderColor: tint(c.warn, 0.45), backgroundColor: tint(c.warn, theme.dark ? 0.12 : 0.07) }]}
    >
      <View style={styles.text}>
        <View style={styles.head}>
          <Badge label="Estimated" tone="amber" />
          <Text style={[styles.title, { color: c.text }]}>These figures are company-wide estimates from a sample</Text>
        </View>
        <Text style={[styles.body, { color: c.mutedText }]}>
          {text.charAt(0).toUpperCase() + text.slice(1)} The full audit measures every employee and team, so it replaces
          these estimates with actual figures.
        </Text>
      </View>
      {onFullAudit ? <GlassButton label="Start full audit" size="sm" onPress={onFullAudit} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 320, gap: 4 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700' },
  body: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
});
