/** Layout pieces shared by the New audit page's Full audit and Demo modes. */
import React, { useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { GlassCard } from '../../components/Glass';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { AUDIT_PAGES, type AuditPage } from '../auditPages';

/** Row of pills for the Audit section's pages (New audit / History / Evidence / Evaluation). */
export function AuditPills({ active, onChange }: { active: AuditPage; onChange: (page: AuditPage) => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.pills} accessibilityRole="tablist" accessibilityLabel="Audit pages">
      {AUDIT_PAGES.map((p) => {
        const on = p.key === active;
        return (
          <Pressable
            key={p.key}
            onPress={() => onChange(p.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
              styles.pill,
              on
                ? { backgroundColor: c.buttonBg, borderColor: 'transparent' }
                : { backgroundColor: c.glass, borderColor: hovered || pressed ? c.primary : c.inputBorder },
            ]}
          >
            <Text style={[styles.pillText, { color: on ? c.buttonText : c.text }]}>{p.short}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A card with a numbered circle and a title: one step of setting up an audit. */
export function StepCard({
  n,
  title,
  subtitle,
  children,
}: {
  n: number;
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <GlassCard style={styles.card}>
      <View style={styles.cardHead}>
        <View style={[styles.num, { backgroundColor: c.buttonBg }]}>
          <Text style={[styles.numText, { color: c.buttonText }]}>{n}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={[styles.cardTitle, { color: c.text }]} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={[styles.cardSub, { color: c.mutedText }]}>{subtitle}</Text> : null}
        </View>
      </View>
      {children}
    </GlassCard>
  );
}

/** Width at which the step cards sit in two columns. */
const TWO_COLUMNS = 760;

/**
 * The three step cards: Details and Run on the left, Choose data on the right
 * on wide screens; stacked in order (1, 2, 3) on narrow ones.
 */
export function StepGrid({ details, data, run }: { details: React.ReactNode; data: React.ReactNode; run: React.ReactNode }) {
  const [wide, setWide] = useState(false);
  const onLayout = (e: LayoutChangeEvent) => setWide(e.nativeEvent.layout.width >= TWO_COLUMNS);
  return (
    <View onLayout={onLayout}>
      {wide ? (
        <View style={styles.grid}>
          <View style={styles.col}>
            {details}
            {run}
          </View>
          <View style={styles.col}>{data}</View>
        </View>
      ) : (
        <>
          {details}
          {data}
          {run}
        </>
      )}
    </View>
  );
}

export type StepRowStatus = 'done' | 'running' | 'failed' | 'skipped' | 'waiting' | 'not run';

const ROW_BADGE: Record<StepRowStatus, { label: string; tone: BadgeTone }> = {
  done: { label: 'Done', tone: 'green' },
  running: { label: 'Running', tone: 'teal' },
  failed: { label: 'Failed', tone: 'red' },
  skipped: { label: 'Skipped', tone: 'muted' },
  waiting: { label: 'Waiting', tone: 'muted' },
  'not run': { label: 'Not run', tone: 'muted' },
};

/** One step of a run: a phase tag, the step's name, an optional detail line, and a status badge. */
export function StepRow({
  tag,
  title,
  detail,
  status,
}: {
  tag?: string;
  title: string;
  detail?: string;
  status: StepRowStatus;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const badge = ROW_BADGE[status];
  return (
    <View
      style={[
        styles.row,
        { backgroundColor: c.inputBg, borderColor: status === 'running' ? c.accent : c.glassBorder },
      ]}
    >
      <View style={styles.flex}>
        {tag ? <Text style={[styles.tag, { color: c.primary }]}>{tag}</Text> : null}
        <Text style={[styles.rowTitle, { color: c.text }]} numberOfLines={2}>
          {title}
        </Text>
        {detail ? (
          <Text style={[styles.rowDetail, { color: c.mutedText }]} numberOfLines={3}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Badge label={badge.label} tone={badge.tone} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  pill: { borderWidth: 1, borderRadius: 99, paddingVertical: 6, paddingHorizontal: 14 },
  pillText: { fontFamily: fonts.body, fontSize: 12.5, fontWeight: '600' },
  card: { marginBottom: 18 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 14 },
  num: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: fonts.body, fontSize: 14, fontWeight: '800' },
  cardTitle: { fontFamily: fonts.body, fontSize: 17, fontWeight: '700', lineHeight: 28 },
  cardSub: { fontFamily: fonts.body, fontSize: 13, marginTop: 2 },
  grid: { flexDirection: 'row', alignItems: 'flex-start', gap: 18 },
  col: { flex: 1, minWidth: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  tag: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  rowTitle: { fontFamily: fonts.body, fontSize: 13.5, fontWeight: '700' },
  rowDetail: { fontFamily: fonts.body, fontSize: 12, marginTop: 2 },
});
