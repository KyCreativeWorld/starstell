import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { GlassButton, GlassCard } from '../../components/Glass';
import { PageHeader } from '../../components/PageHeader';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { useToast } from '../../components/Toast';
import { useReport } from '../../report/ReportContext';
import { reportId } from '../../report/reportStore';
import { formatMoney } from '../../report/format';
import type { Report } from '../../report/types';
import { auditPageStyles as page } from './styles';

const SOURCE: Record<string, { label: string; tone: BadgeTone }> = {
  full: { label: 'Full audit', tone: 'teal' },
  demo: { label: 'Demo audit', tone: 'amber' },
  engine: { label: 'Starstell engine', tone: 'teal' },
  upload: { label: 'Uploaded', tone: 'muted' },
};

const sourceOf = (r: Report) => SOURCE[r.audit?.kind ?? (r.engine ? 'engine' : 'upload')];

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Audit › History: the reports loaded recently (audits and uploads), each with a Load button. */
export function AuditHistoryPage({ onStartAudit, onOpenReport }: { onStartAudit: () => void; onOpenReport: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const toast = useToast();
  const { report, history, switchReport, removeReport } = useReport();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const currentId = report ? reportId(report) : null;

  return (
    <ScrollView contentContainerStyle={page.scroll}>
      <PageHeader
        title="Audit history" eyebrow="Audit"
        subtitle="Audits you've run and reports you've loaded on this device, newest first."
        actions={<GlassButton label="+ New audit" size="sm" onPress={onStartAudit} />}
      />
      {!history.length ? (
        <GlassCard>
          <Text style={[page.empty, { color: c.mutedText }]}>
            No audits yet. Run an audit, or upload a report on the Report tab, and it will be listed here.
          </Text>
        </GlassCard>
      ) : (
        <View style={styles.list}>
          {history.map((e) => {
            const current = e.id === currentId;
            const src = sourceOf(e.report);
            const audit = e.report.audit;
            const failed = audit?.steps.filter((s) => s.status === 'failed').length ?? 0;
            return (
              <GlassCard key={e.id} style={styles.row}>
                <View style={styles.main}>
                  <View style={styles.badges}>
                    <Badge label={src.label} tone={src.tone} />
                    {audit?.simplified ? <Badge label="Simplified" tone="muted" /> : null}
                    {current ? <Badge label="Loaded now" tone="green" /> : null}
                    {failed ? <Badge label={`${failed} step${failed === 1 ? '' : 's'} failed`} tone="red" /> : null}
                  </View>
                  <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                    {e.label}
                  </Text>
                  <Text numberOfLines={2} style={[styles.detail, { color: c.mutedText }]}>
                    {[
                      `${e.report.bottlenecks.length} bottleneck${e.report.bottlenecks.length === 1 ? '' : 's'}`,
                      e.report.totals.annualCost !== undefined ? `${formatMoney(e.report.totals.annualCost, true)}/yr` : undefined,
                      audit ? `${audit.files.length} file${audit.files.length === 1 ? '' : 's'} read` : undefined,
                      `loaded ${when(e.loadedAt)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {confirmId === e.id ? (
                    <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: c.text }]}>
                      Remove this report? This also erases your conversation with Stella.
                    </Text>
                  ) : null}
                </View>
                <View style={styles.actions}>
                  {confirmId === e.id ? (
                    <>
                      <GlassButton
                        label="Confirm remove"
                        size="sm"
                        onPress={() => {
                          removeReport(e.id);
                          setConfirmId(null);
                          toast(`Removed ${e.label}`);
                        }}
                        accessibilityLabel={`Confirm removing ${e.label}`}
                      />
                      <GlassButton label="Cancel" size="sm" variant="ghost" onPress={() => setConfirmId(null)} />
                    </>
                  ) : (
                    <>
                      {current ? (
                        <GlassButton label="Open report" size="sm" variant="ghost" onPress={onOpenReport} />
                      ) : (
                        <GlassButton
                          label="Load"
                          size="sm"
                          onPress={async () => {
                            await switchReport(e.id);
                            toast(`Loaded ${e.label}`);
                          }}
                          accessibilityLabel={`Load ${e.label}`}
                        />
                      )}
                      <GlassButton
                        label="Remove"
                        size="sm"
                        variant="ghost"
                        onPress={() => setConfirmId(e.id)}
                        accessibilityLabel={`Remove ${e.label}`}
                      />
                    </>
                  )}
                </View>
              </GlassCard>
            );
          })}
          <Text style={[styles.foot, { color: c.mutedText }]}>The last 8 are kept.</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16, paddingVertical: 16 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Too narrow for this beside the buttons (phones): the buttons wrap below.
  main: { flexGrow: 1, flexShrink: 1, flexBasis: 220, gap: 4, minWidth: 0 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  title: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  detail: { fontFamily: fonts.body, fontSize: 13 },
  foot: { fontFamily: fonts.body, fontSize: 12, textAlign: 'center', marginTop: 4 },
});
