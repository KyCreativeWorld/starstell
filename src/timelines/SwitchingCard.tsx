/**
 * Task switching per team, worked out from the SAMPLE day timelines (audits
 * don't measure task switching yet). Each team gets a Healthy / Watch /
 * Overloaded badge from the simple limits stated in the card.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { Badge, type BadgeTone } from '../components/ui/Badge';
import { KpiTile } from '../components/ui/KpiTile';
import { ProgressBar } from '../components/ui/Bars';
import { formatMinutes } from '../employees/dayTimeline';
import { SHORT_PIECE_MINUTES, SWITCH_LIMITS, type SwitchMetrics, type SwitchStatus } from './switching';

const TONE: Record<SwitchStatus, BadgeTone> = { Healthy: 'green', Watch: 'amber', Overloaded: 'red' };
const one = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const pctText = (n: number) => `${Math.round(n * 100)}%`;

export function SwitchingKpis({ company }: { company: SwitchMetrics | null }) {
  return (
    <View style={styles.kpis}>
      <KpiTile
        label="Task switches a day"
        value={company ? one(company.switchesPerDay) : undefined}
        hint={company ? `${one(company.switchesPerHour)} an hour · sample data` : 'Sample data'}
        hintTone="muted"
      />
      <KpiTile
        label="Average focus stretch"
        value={company?.avgFocusBlock != null ? formatMinutes(Math.round(company.avgFocusBlock)) : undefined}
        hint="Before switching away · sample data"
        hintTone="muted"
      />
      <KpiTile
        label="Broken-up time"
        value={company ? pctText(company.fragmentedShare) : undefined}
        hint={`Day in pieces under ${SHORT_PIECE_MINUTES} min · sample data`}
        hintTone="muted"
      />
    </View>
  );
}

export function SwitchingCard({ teams }: { teams: { key: string; name: string; metrics: SwitchMetrics | null }[] }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <GlassCard style={styles.card}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text style={[styles.title, { color: c.text }]}>Task switching by team</Text>
          <Text style={[styles.sub, { color: c.mutedText }]}>
            Average per person for the chosen day · <Text style={{ color: c.accent }}>Sample data</Text> {"(audits don't measure task switching yet)"}
          </Text>
        </View>
      </View>

      <View style={[styles.rule, { backgroundColor: c.inputBg, borderColor: c.inputBorder }]}>
        <Text style={[styles.ruleText, { color: c.mutedText }]}>
          <Text style={{ color: c.text, fontWeight: '700' }}>How the badge is set: </Text>
          Overloaded above {SWITCH_LIMITS.overloaded} switches a day or {pctText(SWITCH_LIMITS.fragmentedOverloaded)}{' '}
          broken-up time. Watch above {SWITCH_LIMITS.watch} switches or {pctText(SWITCH_LIMITS.fragmentedWatch)}.
          Otherwise Healthy.
        </Text>
      </View>

      <View style={styles.rows}>
        {teams.map((t) => {
          const m = t.metrics;
          const fragColor = !m
            ? c.mutedText
            : m.fragmentedShare > SWITCH_LIMITS.fragmentedOverloaded
              ? c.danger
              : m.fragmentedShare > SWITCH_LIMITS.fragmentedWatch
                ? c.warn
                : c.good;
          return (
            <View key={t.key} style={[styles.row, { borderColor: c.glassBorder }]}>
              <View style={styles.rowHead}>
                <Text style={[styles.team, { color: c.text }]} numberOfLines={1}>
                  {t.name}
                </Text>
                {m ? <Badge label={m.status} tone={TONE[m.status]} /> : <Badge label="Not available" tone="muted" />}
              </View>
              {m ? (
                <View style={styles.stats}>
                  <Stat label="Switches a day" value={one(m.switchesPerDay)} />
                  <Stat label="Switches an hour" value={one(m.switchesPerHour)} />
                  <Stat
                    label="Average focus stretch"
                    value={m.avgFocusBlock != null ? formatMinutes(Math.round(m.avgFocusBlock)) : 'Not available'}
                  />
                  <View style={styles.stat}>
                    <Text style={[styles.statLabel, { color: c.mutedText }]}>Broken-up time</Text>
                    <View style={styles.barRow}>
                      <Text style={[styles.statValue, { color: c.text }]}>{pctText(m.fragmentedShare)}</Text>
                      <View style={styles.flex}>
                        <ProgressBar
                          value={m.fragmentedShare / 0.4}
                          color={fragColor}
                          label={`${t.name}: ${pctText(m.fragmentedShare)} of the day in short pieces`}
                        />
                      </View>
                    </View>
                  </View>
                </View>
              ) : (
                <Text style={[styles.statLabel, { color: c.mutedText }]}>No workday on the chosen day.</Text>
              )}
            </View>
          );
        })}
      </View>
    </GlassCard>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.stat}>
      <Text style={[styles.statLabel, { color: c.mutedText }]}>{label}</Text>
      <Text style={[styles.statValue, { color: c.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 18 },
  card: { marginBottom: 18, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { fontFamily: fonts.body, fontSize: 19, fontWeight: '700' },
  sub: { fontFamily: fonts.body, fontSize: 13, marginTop: 2 },
  rule: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  ruleText: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18 },
  rows: { gap: 0 },
  row: { borderTopWidth: 1, paddingVertical: 12, gap: 10 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  team: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 10 },
  stat: { flexGrow: 1, flexBasis: 150, gap: 3 },
  statLabel: { fontFamily: fonts.body, fontSize: 12 },
  statValue: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
