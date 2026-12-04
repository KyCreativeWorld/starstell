import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { EvidenceChip } from '../evidence/EvidenceChip';
import type { Alert } from './data';

/** Short callouts above the table, each with a colored left edge. */
export function AlertCards({ alerts, onOpenSolutions }: { alerts: Alert[]; onOpenSolutions: (id: string) => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  if (!alerts.length) return null;
  return (
    <View style={styles.grid}>
      {alerts.map((a) => {
        const edge = { danger: c.danger, warn: c.warn, primary: c.primary, muted: c.mutedText }[a.tone];
        return (
          <GlassCard key={a.key} style={[styles.card, { borderLeftColor: edge }]}>
            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: c.text }]}>{a.title}</Text>
              {a.evidence ? <EvidenceChip id={a.evidence} /> : null}
            </View>
            <Text style={[styles.body, { color: c.mutedText }]}>{a.body}</Text>
            {a.bottleneckId ? (
              <Pressable
                onPress={() => onOpenSolutions(a.bottleneckId!)}
                accessibilityRole="link"
                accessibilityLabel={`View solutions: ${a.body}`}
                style={styles.link}
              >
                {({ hovered }: { pressed: boolean; hovered?: boolean }) => (
                  <Text style={[styles.linkText, { color: c.accent, textDecorationLine: hovered ? 'underline' : 'none' }]}>
                    View solutions ›
                  </Text>
                )}
              </Pressable>
            ) : null}
          </GlassCard>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 16 },
  card: { flexGrow: 1, flexBasis: 260, minWidth: 0, borderLeftWidth: 4, paddingVertical: 16, paddingHorizontal: 18, gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  title: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  body: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  link: { alignSelf: 'flex-start', marginTop: 2 },
  linkText: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700' },
});
