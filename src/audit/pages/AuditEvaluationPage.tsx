import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { GlassButton, GlassCard } from '../../components/Glass';
import { PageHeader } from '../../components/PageHeader';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { KpiTile } from '../../components/ui/KpiTile';
import { ProgressBar } from '../../components/ui/Bars';
import { useEvidence } from '../../evidence/EvidenceContext';
import { useReport } from '../../report/ReportContext';
import type { AuditRunInfo } from '../../report/types';
import { citedIds } from '../reportCitations';
import { type CheckResult, runSelfChecks } from '../selfChecks';
import { auditPageStyles as page } from './styles';

const STATUS: Record<AuditRunInfo['steps'][number]['status'], { label: string; tone: BadgeTone }> = {
  done: { label: 'Done', tone: 'green' },
  skipped: { label: 'Skipped', tone: 'muted' },
  failed: { label: 'Failed', tone: 'red' },
  'not run': { label: 'Not run', tone: 'muted' },
};

function duration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Audit › Evaluation: how the loaded report's audit run went, and built-in checks of the app's own readers. */
export function AuditEvaluationPage() {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const { lookup } = useEvidence();
  const [checks, setChecks] = useState<CheckResult[] | null>(null);
  const [running, setRunning] = useState(false);

  const audit = report?.audit;
  const steps: AuditRunInfo['steps'] = useMemo(
    () =>
      audit?.steps ??
      report?.engine?.steps.map((s) => ({ phase: s.phase, step: s.step, title: s.title, status: s.status, detail: s.detail })) ??
      [],
    [audit, report],
  );
  const done = steps.filter((s) => s.status === 'done').length;
  const failed = steps.filter((s) => s.status === 'failed').length;
  const ids = useMemo(() => (report ? citedIds(report) : []), [report]);
  const valid = ids.filter((id) => lookup(id)).length;

  const runChecks = async () => {
    setRunning(true);
    try {
      setChecks(await runSelfChecks());
    } finally {
      setRunning(false);
    }
  };
  const passed = checks?.filter((x) => x.passed).length ?? 0;

  return (
    <ScrollView contentContainerStyle={page.scroll}>
      <PageHeader
        title="Evaluation"
        subtitle={
          report
            ? `The run behind ${audit?.name ?? report.client ?? report.title ?? report.fileName}, and checks of the app itself.`
            : 'How an audit run went, and checks of the app itself.'
        }
      />

      <View style={page.tiles}>
        <KpiTile
          label="Run time"
          value={audit ? duration(Date.parse(audit.finishedAt) - Date.parse(audit.startedAt)) : undefined}
          hint={audit ? `${audit.kind === 'demo' ? 'Demo' : audit.kind === 'engine' ? 'Engine' : 'Full'} audit` : report ? 'Uploaded report' : 'No report loaded'}
          hintTone="muted"
        />
        <KpiTile
          label="Steps done"
          value={steps.length ? `${done} of ${steps.length}` : undefined}
          hint={steps.length ? `${steps.length - done - failed} skipped or not run` : undefined}
          hintTone="muted"
        />
        <KpiTile
          label="Steps failed"
          value={steps.length ? String(failed) : undefined}
          hint={steps.length ? (failed ? 'See the steps below' : 'None failed') : undefined}
          hintTone={failed ? 'danger' : 'good'}
        />
        <KpiTile
          label="Valid citations"
          value={ids.length ? `${Math.round((valid / ids.length) * 100)}%` : undefined}
          hint={ids.length ? `${valid} of ${ids.length} evidence IDs found` : report ? 'The report cites no evidence IDs' : undefined}
          hintTone={ids.length && valid === ids.length ? 'good' : ids.length ? 'danger' : 'muted'}
        />
      </View>

      <GlassCard style={page.card}>
        <Text style={[page.cardTitle, { color: c.text }]}>Run steps</Text>
        {!steps.length ? (
          <Text style={[page.body, { color: c.mutedText }]}>
            Not available.{' '}
            {report ? 'This report wasn’t made by an audit run in this app.' : 'Load a report from an audit to see its steps.'}
          </Text>
        ) : (
          <>
            <ProgressBar value={done / steps.length} label={`${done} of ${steps.length} steps done`} />
            {steps.map((s) => (
              <View key={`${s.phase}-${s.step}`} style={[page.row, { borderBottomColor: c.glassBorder }]}>
                <Badge label={`Phase ${s.phase}`} tone="muted" />
                <View style={styles.flex}>
                  <Text style={[page.cell, styles.bold, { color: c.text }]}>
                    {s.step}. {s.title}
                  </Text>
                  {s.detail ? (
                    <Text numberOfLines={2} style={[styles.detail, { color: c.mutedText }]}>
                      {s.detail}
                    </Text>
                  ) : null}
                </View>
                <Badge label={STATUS[s.status].label} tone={STATUS[s.status].tone} />
              </View>
            ))}
          </>
        )}
      </GlassCard>

      <GlassCard style={page.card}>
        <View style={styles.checksHead}>
          <View style={styles.flex}>
            <Text style={[page.cardTitle, { color: c.text }]}>Built-in checks</Text>
            <Text style={[styles.detail, { color: c.mutedText }]}>
              Runs the app’s readers and writers on small sample data, on this device. Nothing is sent or saved.
            </Text>
          </View>
          <GlassButton label={checks ? 'Run again' : 'Run checks'} size="sm" onPress={runChecks} loading={running} />
        </View>
        {checks ? (
          <>
            <Badge
              label={`${passed} of ${checks.length} passed`}
              tone={passed === checks.length ? 'green' : 'red'}
            />
            {checks.map((x) => (
              <View key={x.name} style={[page.row, { borderBottomColor: c.glassBorder }]}>
                <View style={styles.flex}>
                  <Text style={[page.cell, styles.bold, { color: c.text }]}>{x.name}</Text>
                  <Text style={[styles.detail, { color: c.mutedText }]}>{x.about}</Text>
                  <Text style={[styles.detail, { color: x.passed ? c.mutedText : c.danger }]}>{x.detail}</Text>
                </View>
                <Badge label={x.passed ? 'Passed' : 'Failed'} tone={x.passed ? 'green' : 'red'} />
              </View>
            ))}
          </>
        ) : null}
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  bold: { fontWeight: '600' },
  detail: { fontFamily: fonts.body, fontSize: 12.5, marginTop: 2 },
  checksHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
