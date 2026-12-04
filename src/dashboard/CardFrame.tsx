/** The shell every report-based dashboard card is drawn in, plus its small text pieces. */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { CARD_BY_ID, type CardId } from './cards';

/** Tappable card shell. Number tiles get a small uppercase label; charts get a title. */
export function Frame({
  id,
  kind,
  title,
  right,
  onPress,
  children,
}: {
  id: CardId;
  kind: 'kpi' | 'chart';
  title?: string;
  /** Shown at the right end of a chart card's title row (e.g. a badge). */
  right?: React.ReactNode;
  onPress?: () => void;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const label = title ?? CARD_BY_ID[id].title;
  const heading = (
    <Text
      numberOfLines={1}
      style={[
        kind === 'kpi' ? styles.kpiLabel : styles.chartTitle,
        right ? styles.grow : null,
        { color: kind === 'kpi' ? c.mutedText : c.text },
      ]}
    >
      {label}
    </Text>
  );
  // The card keeps its grid size; anything taller scrolls inside it.
  const card = (
    <GlassCard style={[styles.fill, styles.noPad]}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={kind === 'kpi' ? styles.kpi : styles.chart}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {right ? (
          <View style={styles.titleRow}>
            {heading}
            {right}
          </View>
        ) : (
          heading
        )}
        {children}
      </ScrollView>
    </GlassCard>
  );
  if (!onPress) return card;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.fill, { opacity: pressed ? 0.88 : 1 }]}
    >
      {card}
    </Pressable>
  );
}

/** A number tile's value and its one-line hint. A missing value reads "Not available". */
export function Kpi({
  value,
  caption,
  tone = 'muted',
}: {
  value: string | undefined;
  caption?: string;
  /** Color of the hint, as in the example's KPI tiles. */
  tone?: 'muted' | 'primary' | 'good' | 'danger';
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const missing = value === undefined;
  const hintColor = { muted: c.mutedText, primary: c.primary, good: c.good, danger: c.danger }[tone];
  return (
    <View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.kpiValue, missing ? [styles.kpiMissing, { color: c.mutedText }] : { color: c.text }]}
      >
        {missing ? 'Not available' : value}
      </Text>
      {caption ? (
        <Text numberOfLines={2} style={[styles.caption, { color: missing ? c.mutedText : hintColor }]}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

export function Muted({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  return <Text style={[styles.body, { color: theme.colors.mutedText }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  noPad: { padding: 0 },
  kpi: { padding: 16, gap: 6 },
  kpiLabel: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  kpiValue: { fontFamily: fonts.display, fontSize: 28 },
  kpiMissing: { fontFamily: fonts.body, fontSize: 17, lineHeight: 34 },
  chart: { padding: 18, gap: 16 },
  chartTitle: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  caption: { fontFamily: fonts.body, fontSize: 12, fontWeight: '600', marginTop: 2 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
});
