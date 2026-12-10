import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts, SQUARE } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { formatMoney } from '../report/format';
import type { SolutionRow } from '../report/solutions';
import { PHASES, roadmap } from './plan';

/**
 * 90-day plan: the approved solutions (or the report's recommended ones when
 * nothing is approved yet) placed by how long they take to put in place.
 */
export function RoadmapCard({
  rows,
  source,
  onSelect,
}: {
  rows: SolutionRow[];
  /** What the rows are, for the subtitle. */
  source: 'approved' | 'recommended' | 'none';
  onSelect: (key: string) => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const plan = roadmap(rows);
  const phases = PHASES.filter((p) => p.key.startsWith('p') || plan[p.key].length);

  const sub =
    source === 'approved'
      ? `Your ${rows.length} approved solution${rows.length === 1 ? '' : 's'}, placed by how long each takes to set up.`
      : source === 'recommended'
        ? 'Nothing approved yet, so this shows the report’s recommended solutions. Approve solutions below to build your own plan.'
        : 'Nothing approved yet and the report doesn’t recommend any. Approve solutions below to build a plan.';

  return (
    <GlassCard style={styles.card}>
      <Text style={[styles.title, { color: c.text }]}>90-day plan</Text>
      <Text style={[styles.sub, { color: c.mutedText }]}>{sub}</Text>
      {rows.length ? (
        <View style={styles.cols}>
          {phases.map((p) => (
            <View key={p.key} style={[styles.col, theme.signature && SQUARE, { backgroundColor: c.inputBg, borderColor: c.inputBorder }]}>
              <Text style={[styles.colTitle, { color: p.key === 'unknown' || p.key === 'later' ? c.mutedText : c.primary }]}>
                {p.label}
              </Text>
              {plan[p.key].length ? (
                plan[p.key].map(({ row, timing }) => (
                  <Pressable
                    key={row.key}
                    onPress={() => onSelect(row.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`Show ${row.option.name}`}
                    style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
                      styles.item,
                      theme.signature && SQUARE,
                      { borderColor: c.glassBorder, backgroundColor: c.panel, opacity: pressed ? 0.7 : hovered ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={[styles.itemName, { color: c.text }]} numberOfLines={2}>
                      {row.option.name}
                    </Text>
                    <Text style={[styles.itemMeta, { color: c.mutedText }]} numberOfLines={1}>
                      {row.bottleneck.name}
                    </Text>
                    <Text style={[styles.itemMeta, { color: c.mutedText }]}>
                      {[
                        timing,
                        row.upfront !== undefined ? `${formatMoney(row.upfront, true)} upfront` : undefined,
                        row.savings !== undefined ? `saves ${formatMoney(row.savings, true)}/yr` : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Cost and savings not available'}
                    </Text>
                  </Pressable>
                ))
              ) : (
                <Text style={[styles.empty, { color: c.mutedText }]}>Nothing here</Text>
              )}
            </View>
          ))}
        </View>
      ) : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { padding: 18, gap: 6, marginBottom: 16 },
  title: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  sub: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, marginBottom: 8 },
  cols: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  col: { flexGrow: 1, flexBasis: 220, minWidth: 0, borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  colTitle: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase' },
  item: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 3 },
  itemName: { fontFamily: fonts.body, fontSize: 13.5, fontWeight: '700' },
  itemMeta: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  empty: { fontFamily: fonts.body, fontSize: 12.5, fontStyle: 'italic' },
});
