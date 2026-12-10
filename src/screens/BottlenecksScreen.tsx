import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { PAGE_MAX_WIDTH, PageHeader } from '../components/PageHeader';
import { EstimateBanner } from '../components/EstimateBanner';
import { NoReportPanel } from '../components/NoReportPanel';
import { Icon } from '../components/Icon';
import { Badge } from '../components/ui/Badge';
import { KpiTile } from '../components/ui/KpiTile';
import { sidebarWidthFor } from '../components/Sidebar';
import { useReport } from '../report/ReportContext';
import { formatCount, formatHours, formatMoney } from '../report/format';
import type { Bottleneck, Report } from '../report/types';
import { AlertCards } from '../bottlenecks/AlertCards';
import { HeatMap } from '../bottlenecks/HeatMap';
import { buildAlerts, feasibilityBadge, ordered, sum, teamNames } from '../bottlenecks/data';

const SIDE_PADDING = 16;
/** Below this content width each row stacks its numbers under the name. */
const TABLE_MIN_WIDTH = 760;

/** Bottlenecks tab: alerts, a ranked table linking to solutions, and a score heat map. */
export function BottlenecksScreen({
  onOpenSolutions,
  onOpenReport,
  onStartAudit,
  onFullAudit,
}: {
  onOpenSolutions: (bottleneckId: string) => void;
  onOpenReport: () => void;
  onStartAudit: () => void;
  onFullAudit?: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const available = windowWidth - sidebarWidthFor(windowWidth) - insets.left - insets.right;
  const table = Math.min(available, PAGE_MAX_WIDTH) - SIDE_PADDING * 2 >= TABLE_MIN_WIDTH;

  if (!report) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <PageHeader title="Bottlenecks" eyebrow="Where time is lost" />
        <NoReportPanel what="This page lists every bottleneck in a report and what it costs." onUpload={onOpenReport} onAudit={onStartAudit} />
      </ScrollView>
    );
  }

  const list = ordered(report.bottlenecks);
  const totalCost = report.totals.annualCost ?? sum(list.map((b) => b.annualCost));
  const totalHours = report.totals.hoursPerWeek ?? sum(list.map((b) => b.totalHours));
  const withSolutions = list.filter((b) => b.options.length).length;
  const alerts = buildAlerts(report, list, totalCost);

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <PageHeader title="Bottlenecks" eyebrow="Where time is lost" subtitle="Where time and money are lost, ranked, with links to the fixes." />
      <EstimateBanner onFullAudit={onFullAudit} />

      <View style={styles.kpis}>
        <KpiTile label="Bottlenecks" value={String(list.length)} hint={`${withSolutions} with solutions`} hintTone="muted" />
        <KpiTile label="Yearly cost" value={formatMoney(totalCost, true)} hint="across all bottlenecks" hintTone="danger" />
        <KpiTile label="Time lost" value={formatHours(totalHours)} hint="every week" hintTone="muted" />
      </View>

      <AlertCards alerts={alerts} onOpenSolutions={onOpenSolutions} />

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: c.text }]}>All bottlenecks</Text>
        {table ? (
          <View style={[styles.row, styles.headRow, { borderBottomColor: c.glassBorder }]}>
            <Text style={[styles.colRank, styles.headText, { color: c.mutedText }]}>#</Text>
            <Text style={[styles.colName, styles.headText, { color: c.mutedText }]}>Bottleneck</Text>
            <Text style={[styles.colNum, styles.headText, { color: c.mutedText }]}>Hours/wk</Text>
            <Text style={[styles.colNum, styles.headText, { color: c.mutedText }]}>Employees</Text>
            <Text style={[styles.colNum, styles.headText, { color: c.mutedText }]}>Annual cost</Text>
            <Text style={[styles.colFeas, styles.headText, { color: c.mutedText }]}>Feasibility</Text>
            <View style={styles.colAction} />
          </View>
        ) : null}
        {list.map((b, i) => (
          <BottleneckRow
            key={b.id}
            b={b}
            index={i}
            report={report}
            table={table}
            last={i === list.length - 1}
            onOpenSolutions={() => onOpenSolutions(b.id)}
          />
        ))}
        {!list.length ? (
          <Text style={[styles.body, styles.none, { color: c.mutedText }]}>This report lists no bottlenecks.</Text>
        ) : (
          <Text style={[styles.footnote, { color: c.mutedText }]}>— means the report does not include this number.</Text>
        )}
      </GlassCard>

      {list.length ? <HeatMap report={report} list={list} onOpenSolutions={onOpenSolutions} /> : null}
    </ScrollView>
  );
}

function BottleneckRow({
  b,
  index,
  report,
  table,
  last,
  onOpenSolutions,
}: {
  b: Bottleneck;
  index: number;
  report: Report;
  table: boolean;
  last: boolean;
  onOpenSolutions: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const teams = teamNames(b, report);
  const cost = formatMoney(b.annualCost, true);
  const hours = b.totalHours !== undefined ? formatCount(b.totalHours) : undefined;
  const employees = formatCount(b.employees);
  const feas = feasibilityBadge(b.feasibility);
  const border = last ? null : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.glassBorder };

  if (!table) {
    const meta = [
      cost && `${cost}/yr`,
      hours && `${hours} h/wk`,
      employees && `${employees} employee${b.employees === 1 ? '' : 's'}`,
    ].filter((t): t is string => !!t);
    return (
      <View style={[styles.row, styles.rowStacked, border]}>
        <Text style={[styles.colRank, styles.rank, { color: c.mutedText }]}>{b.rank ?? index + 1}</Text>
        <View style={styles.colName}>
          <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
            {b.name}
          </Text>
          {teams ? (
            <Text style={[styles.teams, { color: c.mutedText }]} numberOfLines={2}>
              {teams}
            </Text>
          ) : null}
          <View style={styles.metaRow}>
            {meta.map((t) => (
              <Text key={t} style={[styles.meta, { color: c.text }]}>
                {t}
              </Text>
            ))}
            {feas ? <Badge label={`${feas.label} feasibility`} tone={feas.tone} /> : null}
          </View>
          <View style={styles.stackedAction}>
            <SolutionsButton b={b} onPress={onOpenSolutions} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <Pressable
      accessible={false}
      focusable={false}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.row,
        border,
        hovered && { backgroundColor: c.inputBg },
      ]}
    >
      <Text style={[styles.colRank, styles.rank, { color: c.mutedText }]}>{b.rank ?? index + 1}</Text>
      <View style={styles.colName}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
          {b.name}
        </Text>
        {teams ? (
          <Text style={[styles.teams, { color: c.mutedText }]} numberOfLines={1}>
            {teams}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.colNum, styles.num, { color: c.text }]}>{hours ?? '—'}</Text>
      <Text style={[styles.colNum, styles.num, { color: c.text }]}>{employees ?? '—'}</Text>
      <Text style={[styles.colNum, styles.num, styles.strong, { color: c.text }]}>{cost ?? '—'}</Text>
      <View style={styles.colFeas}>
        {feas ? <Badge label={feas.label} tone={feas.tone} /> : <Text style={{ color: c.mutedText }}>—</Text>}
      </View>
      <View style={styles.colAction}>
        <SolutionsButton b={b} onPress={onOpenSolutions} />
      </View>
    </Pressable>
  );
}

/** "3 solutions ›" — opens the Solutions tab at this bottleneck. */
function SolutionsButton({ b, onPress }: { b: Bottleneck; onPress: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const n = b.options.length;
  if (!n) return <Text style={[styles.noSolutions, { color: c.mutedText }]}>No solutions</Text>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View ${n} solution${n === 1 ? '' : 's'} for ${b.name}`}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.solutionsBtn,
        {
          borderColor: hovered ? c.primary : c.inputBorder,
          backgroundColor: hovered || pressed ? c.panel : 'transparent',
        },
      ]}
    >
      <Text style={[styles.solutionsText, { color: c.accent }]}>{`${n} solution${n === 1 ? '' : 's'}`}</Text>
      <Icon name="chevron" size={14} color={c.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: {
    width: '100%',
    maxWidth: PAGE_MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: SIDE_PADDING,
    paddingTop: 24,
    paddingBottom: 40,
  },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 16 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  card: { paddingVertical: 8, paddingHorizontal: 0 },
  cardTitle: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  none: { padding: 16 },
  footnote: { fontFamily: fonts.body, fontSize: 11.5, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  rowStacked: { alignItems: 'flex-start' },
  stackedAction: { alignItems: 'flex-start', marginTop: 8 },
  headRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  headText: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  colRank: { width: 22 },
  colName: { flex: 1, minWidth: 0, gap: 2 },
  colNum: { width: 92, textAlign: 'right' },
  colFeas: { width: 104, paddingLeft: 16 },
  colAction: { width: 136, alignItems: 'flex-end' },
  rank: { fontFamily: fonts.body, fontSize: 13, fontWeight: '600', paddingTop: 1 },
  name: { fontFamily: fonts.body, fontSize: 15, fontWeight: '600' },
  teams: { fontFamily: fonts.body, fontSize: 12 },
  num: { fontFamily: fonts.body, fontSize: 14, fontVariant: ['tabular-nums'] },
  strong: { fontWeight: '700' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4, marginTop: 4 },
  meta: { fontFamily: fonts.body, fontSize: 13, fontVariant: ['tabular-nums'] },
  solutionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 6,
    paddingLeft: 12,
    paddingRight: 6,
  },
  solutionsText: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700' },
  noSolutions: { fontFamily: fonts.body, fontSize: 12 },
});
