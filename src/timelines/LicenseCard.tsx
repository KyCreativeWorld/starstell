/**
 * Unused software seats (shelfware), from the engine's 30-day license check.
 * Only audits run in the app with a licenses file have this; otherwise the
 * card says "Not available" and why.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { Badge, type BadgeTone } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/Bars';
import { EvidenceChip } from '../evidence/EvidenceChip';
import { formatMoney } from '../report/format';
import type { LicenseResult } from '../engine/types';

function badgeFor(l: LicenseResult): { label: string; tone: BadgeTone } {
  if (l.dormant_seats === null) return { label: 'Not enough usage data', tone: 'muted' };
  if (l.dormant_seats > 0) return { label: 'Review at renewal', tone: 'amber' };
  return { label: 'All seats used', tone: 'green' };
}

/** `licenses` undefined = no engine result; [] = the audit had no license data. */
export function LicenseCard({ licenses }: { licenses: LicenseResult[] | undefined }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const rows = licenses ?? [];
  const judged = rows.filter((l) => l.annual_reclaimable_usd !== null);
  const waste = judged.reduce((s, l) => s + (l.annual_reclaimable_usd ?? 0), 0);
  const unused = rows.reduce((s, l) => s + (l.dormant_seats ?? 0), 0);

  return (
    <GlassCard style={styles.card}>
      <View>
        <Text style={[styles.title, { color: c.text }]}>Unused software seats</Text>
        <Text style={[styles.sub, { color: c.mutedText }]}>
          Paid seats nobody used in the last 30 days, and what they cost a year.
        </Text>
      </View>

      {!rows.length ? (
        <View style={[styles.empty, { backgroundColor: c.inputBg, borderColor: c.inputBorder }]}>
          <Text style={[styles.emptyTitle, { color: c.mutedText }]}>Not available</Text>
          <Text style={[styles.emptyText, { color: c.mutedText }]}>
            {licenses
              ? 'This audit had no license data (no licenses file, or too few seats per tool).'
              : 'Needs an audit run in the app that includes license data.'}
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.summary}>
            <Text style={[styles.summaryText, { color: c.mutedText }]}>
              <Text style={[styles.summaryValue, { color: c.text }]}>{unused}</Text> unused seats ·{' '}
              <Text style={[styles.summaryValue, { color: c.text }]}>
                {judged.length ? formatMoney(waste) : 'Not available'}
              </Text>{' '}
              a year in unused seats you could cancel
            </Text>
          </View>
          <View>
            {rows.map((l) => {
              const b = badgeFor(l);
              const use = l.utilization_pct;
              return (
                <View key={l.tool} style={[styles.row, { borderColor: c.glassBorder }]}>
                  <View style={styles.rowHead}>
                    <Text style={[styles.tool, { color: c.text }]} numberOfLines={1}>
                      {l.tool}
                    </Text>
                    <Badge label={b.label} tone={b.tone} />
                    <View style={styles.spacer} />
                    {l.evidence ? <EvidenceChip id={l.evidence} /> : null}
                  </View>
                  <View style={styles.stats}>
                    <Stat label="Paid seats" value={String(l.paid_seats)} />
                    <Stat
                      label="Used / unused"
                      value={l.active_seats === null || l.dormant_seats === null ? 'Not available' : `${l.active_seats} / ${l.dormant_seats}`}
                    />
                    <Stat
                      label="Yearly cost of unused seats"
                      value={l.annual_reclaimable_usd === null ? 'Not available' : (formatMoney(l.annual_reclaimable_usd) ?? 'Not available')}
                      strong={!!l.annual_reclaimable_usd}
                    />
                    <View style={styles.stat}>
                      <Text style={[styles.statLabel, { color: c.mutedText }]}>Seats in use</Text>
                      {use === null ? (
                        <Text style={[styles.statValue, { color: c.mutedText }]}>Not available</Text>
                      ) : (
                        <View style={styles.barRow}>
                          <Text style={[styles.statValue, { color: c.text }]}>{Math.round(use)}%</Text>
                          <View style={styles.flex}>
                            <ProgressBar
                              value={use / 100}
                              color={use >= 90 ? c.good : use >= 70 ? c.warn : c.danger}
                              label={`${l.tool}: ${Math.round(use)}% of seats in use`}
                            />
                          </View>
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </>
      )}
    </GlassCard>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const missing = value === 'Not available';
  return (
    <View style={styles.stat}>
      <Text style={[styles.statLabel, { color: c.mutedText }]}>{label}</Text>
      <Text style={[styles.statValue, { color: missing ? c.mutedText : strong ? c.success : c.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  spacer: { flex: 1 },
  card: { marginBottom: 18, gap: 14 },
  title: { fontFamily: fonts.body, fontSize: 19, fontWeight: '700' },
  sub: { fontFamily: fonts.body, fontSize: 13, marginTop: 2 },
  empty: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, gap: 3 },
  emptyTitle: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700' },
  emptyText: { fontFamily: fonts.body, fontSize: 13 },
  summary: {},
  summaryText: { fontFamily: fonts.body, fontSize: 13.5 },
  summaryValue: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  row: { borderTopWidth: 1, paddingVertical: 12, gap: 10 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  tool: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 10 },
  stat: { flexGrow: 1, flexBasis: 150, gap: 3 },
  statLabel: { fontFamily: fonts.body, fontSize: 12 },
  statValue: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
