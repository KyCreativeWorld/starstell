import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { PAGE_MAX_WIDTH, PageHeader } from '../components/PageHeader';
import { EstimateBanner } from '../components/EstimateBanner';
import { NoReportPanel } from '../components/NoReportPanel';
import { useReport } from '../report/ReportContext';
import { formatCount, formatHours } from '../report/format';

const NA = 'Not available';

/**
 * Skills tab: team-level only (no per-person pages). Shows each team from the
 * loaded report and its reskilling options; skill coverage needs data audits
 * don't collect yet, so it says "Not available".
 */
export function SkillsScreen({
  onOpenReport,
  onStartAudit,
  onFullAudit,
}: {
  onOpenReport: () => void;
  onStartAudit: () => void;
  onFullAudit?: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();

  if (!report) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <PageHeader title="Skills" eyebrow="People" />
        <NoReportPanel
          what="This page shows each team and the reskilling options in a report."
          onUpload={onOpenReport}
          onAudit={onStartAudit}
        />
      </ScrollView>
    );
  }

  const reskilling = report.bottlenecks.flatMap((b) =>
    b.options.filter((o) => /reskill|training|upskill/i.test(`${o.type ?? ''} ${o.name}`)).map((o) => ({ b, o })),
  );

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <PageHeader title="Skills" eyebrow="People" subtitle={`Teams and reskilling · ${report.teams.length} teams`} />
      <EstimateBanner onFullAudit={onFullAudit} />

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: c.text }]}>Teams</Text>
        {report.teams.length ? (
          <View>
            <Row cells={['Team', 'Headcount', 'Affected', 'Hours lost / wk', 'Bottlenecks']} head />
            {report.teams.map((t) => (
              <Row
                key={t.id}
                cells={[
                  t.name,
                  formatCount(t.headcount) ?? NA,
                  formatCount(t.employeesAffected) ?? NA,
                  formatHours(t.hoursLost) ?? NA,
                  String(t.bottleneckIds.length),
                ]}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.na, { color: c.mutedText }]}>{NA}</Text>
        )}
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: c.text }]}>Skill coverage by team</Text>
        <Text style={[styles.na, { color: c.mutedText }]}>
          {NA}. Audits don’t measure team skills yet.
        </Text>
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: c.text }]}>Reskilling options</Text>
        {reskilling.length ? (
          <View>
            <Row cells={['Bottleneck', 'Option', 'Upfront cost', 'Annual savings']} head />
            {reskilling.map(({ b, o }) => (
              <Row
                key={`${b.id}-${o.letter}`}
                cells={[b.name, `${o.name}${o.recommended ? ' (recommended)' : ''}`, o.upfrontCost ?? NA, o.annualSavings ?? NA]}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.na, { color: c.mutedText }]}>{NA}. This report has no reskilling options.</Text>
        )}
      </GlassCard>
    </ScrollView>
  );
}

function Row({ cells, head }: { cells: string[]; head?: boolean }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={[styles.row, { borderBottomColor: c.glassBorder }]}>
      {cells.map((text, i) => (
        <Text
          key={i}
          style={[
            styles.cell,
            i === 0 && styles.firstCell,
            head ? [styles.headCell, { color: c.mutedText }] : { color: c.text },
          ]}
        >
          {text}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { width: '100%', maxWidth: PAGE_MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 24, paddingBottom: 40 },
  card: { marginBottom: 16, gap: 10 },
  cardTitle: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  na: { fontFamily: fonts.body, fontSize: 14 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 9, borderBottomWidth: 1 },
  cell: { flex: 1, fontFamily: fonts.body, fontSize: 13.5 },
  firstCell: { flex: 2, fontWeight: '600' },
  headCell: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
});
