import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassButton, GlassCard } from '../components/Glass';
import { PAGE_MAX_WIDTH, PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toast';
import { useEvidence } from '../evidence/EvidenceContext';
import { Field } from '../components/Field';
import { Icon } from '../components/Icon';
import { Markdown } from '../components/Markdown';
import { type AuditFolder, FolderPickError, pickAuditFolder, releaseAuditFolder } from '../audit/folderPicker';
import { readAuditFiles } from '../audit/readAuditFiles';
import { buildRunInfo } from '../audit/runInfo';
import { AuditRunError, createModelClient } from '../audit/pipeline/modelClient';
import { DEMO_DATA_BUDGET, demoAvailable, type DemoResult, describeTrim, prepareDemoData, runDemoAudit } from '../audit/demo/runDemo';
import type { FitResult } from '../audit/demo/trimToBudget';
import { canDownload } from '../audit/download';
import { downloadMarkdown } from '../report/exportReport';
import { importReport } from '../report/importReport';
import { useSimplifiedReport } from '../settings/simplifiedReport';
import { SimplifiedToggle } from '../audit/ui/SimplifiedToggle';
import { describeStats, type ReadabilityStats, simplifyReport } from '../audit/simplify';
import { ReportParseError } from '../report/parseReport';
import { useReport } from '../report/ReportContext';
import type { TabName } from '../components/Sidebar';
import { useAiConfig } from '../settings/AiConfigContext';
import { StepCard, StepGrid, StepRow } from '../audit/ui/AuditUi';
import { AuditDropZone } from '../audit/ui/AuditDropZone';
import type { ReadDrop } from '../audit/ui/dropFiles';
import { Badge } from '../components/ui/Badge';

const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const kTokens = (t: number) => `${Math.round(t / 1000).toLocaleString('en-US')}K`;

/**
 * Demo audit: a single-pass audit of a small sample of almost any workplace data
 * that follows audit_process/demo_audit.md and shows the report on screen.
 */
export function DemoAuditScreen({
  onNavigate,
  headerActions,
}: {
  onNavigate?: (tab: TabName) => void;
  /** Shown on the right of the title row (the Full audit / Demo toggle). */
  headerActions?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { savedAi } = useAiConfig();
  const { setReport } = useReport();
  const toast = useToast();
  const { registerFiles } = useEvidence();
  /** Whether the demo's report was loaded into the Report tab, or why not. */
  const [loadNote, setLoadNote] = useState<{ ok: boolean; text: string } | null>(null);

  const [name, setName] = useState('');
  const [simplified] = useSimplifiedReport();
  const [readNote, setReadNote] = useState<string | null>(null);
  // Headcount, so the demo can scale its sample to the whole company.
  const [employees, setEmployees] = useState('');
  const [teamSizes, setTeamSizes] = useState('');
  const [folder, setFolder] = useState<AuditFolder | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<(DemoResult & { name: string }) | null>(null);
  /** The chosen folder, read and checked against the demo's size limit (trimmed if it was over). */
  const [fit, setFit] = useState<FitResult | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const folderRef = useRef<AuditFolder | null>(null);
  useEffect(() => () => releaseAuditFolder(folderRef.current), []);

  const running = progress !== null;
  // A running clock: the demo is meant to finish in 3–8 minutes.
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [running]);

  /** Takes a folder from the picker or from files dropped on the page. */
  const load = async (get: () => Promise<AuditFolder | null>) => {
    setError(null);
    setPicking(true);
    try {
      const picked = await get();
      if (!picked) return;
      if (!picked.files.length) {
        setError('That folder has no files in it.');
        return;
      }
      releaseAuditFolder(folderRef.current);
      folderRef.current = picked;
      setFolder(picked);
      setFit(null);
      if (!name.trim()) setName(picked.name);
      setPicking(false);

      // Read it now, so the size check (and any trim notice) shows before the run.
      setChecking('Reading files…');
      const data = await readAuditFiles(picked.files, (done, total) => setChecking(`Reading files… ${done} of ${total}`));
      // With an AI key saved, the AI can help find dates the app can't (header and first rows of a file only).
      let client = null;
      try {
        client = savedAi.apiKey.trim() ? createModelClient(savedAi.apiKey, savedAi.model) : null;
      } catch {
        client = null;
      }
      if (folderRef.current === picked) registerFiles(data.files);
      const fitted = await prepareDemoData(data, client, (m) => {
        if (folderRef.current === picked) setChecking(m);
      });
      if (folderRef.current === picked) setFit(fitted);
    } catch (e) {
      setError(e instanceof FolderPickError ? e.message : "Couldn't open that folder. Try again.");
    } finally {
      setPicking(false);
      setChecking(null);
    }
  };

  const choose = () => load(pickAuditFolder);
  const drop = (read: ReadDrop) => {
    if (!running && !checking) void load(read);
  };

  const remove = () => {
    releaseAuditFolder(folderRef.current);
    folderRef.current = null;
    setFolder(null);
    setFit(null);
    setError(null);
  };

  const start = async () => {
    if (!folder || !fit?.ok) return;
    const auditName = name.trim() || folder.name;
    if (!savedAi.apiKey.trim()) {
      setError('Add an AI API key in Settings before running the demo.');
      return;
    }
    let client;
    try {
      client = createModelClient(savedAi.apiKey, savedAi.model);
    } catch (e) {
      setError(e instanceof AuditRunError ? e.message : 'Check the AI settings.');
      return;
    }
    setError(null);
    setResult(null);
    setLoadNote(null);
    setReadNote(null);
    setElapsed(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setProgress('Starting…');
      const startedAt = new Date();
      const out = await runDemoAudit({
        client,
        auditName,
        data: fit.data,
        trim: fit.trim,
        headcount: { total: Number(employees.replace(/[^\d.]/g, '')) || undefined, teams: teamSizes },
        signal: controller.signal,
        onProgress: setProgress,
        simplified,
      });
      const readability: ReadabilityStats[] = out.readability ? [out.readability] : [];
      setResult({ ...out, name: auditName });
      toast(out.blocked ? 'Demo audit stopped' : 'Demo audit finished');
      // Load the report into the Report tab (the AI maps it into the report layout).
      if (!out.blocked && !controller.signal.aborted) {
        try {
          const imported = await importReport(
            { kind: 'markdown', text: out.markdown, fileName: `${auditName}.md` },
            { client, onProgress: setProgress, signal: controller.signal },
          );
          // Simplified report: check the mapped report's text too.
          if (simplified) {
            const checked = await simplifyReport(client, imported.report, { onProgress: setProgress, signal: controller.signal });
            imported.report = checked.value;
            readability.push(checked.stats);
          }
          // Saved with the report: how the run went, and the file records it cites.
          // Named exactly as typed in Report name.
          imported.report.client = auditName;
          imported.report.title = auditName;
          imported.report.audit = buildRunInfo({
            kind: 'demo',
            name: auditName,
            startedAt,
            model: savedAi.model.trim() || undefined,
            steps: [
              { phase: 1, step: 1, title: 'Demo audit (single pass)', status: 'done' },
              { phase: 1, step: 2, title: 'Map into the report layout', status: 'done' },
            ],
            data: fit.data,
            citedIn: [out.markdown],
          });
          if (simplified) imported.report.audit.simplified = true;
          setReport(imported.report);
          setLoadNote({
            ok: true,
            text: `Loaded into the Report tab: ${imported.report.bottlenecks.length} bottlenecks across ${imported.report.teams.length} teams.`,
          });
        } catch (e) {
          setLoadNote({
            ok: false,
            text: `Not loaded into the Report tab: ${
              e instanceof ReportParseError || e instanceof AuditRunError ? e.message : 'the report could not be read.'
            }`,
          });
        }
      }
      setReadNote(describeStats(readability) ?? null);
    } catch (e) {
      setError(
        controller.signal.aborted
          ? 'Demo cancelled.'
          : e instanceof AuditRunError || e instanceof FolderPickError
            ? e.message
            : e instanceof Error && e.message
              ? `The demo stopped: ${e.message}`
              : 'The demo stopped because of an unexpected error.',
      );
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  const cancel = () => abortRef.current?.abort();

  const details = (
    <StepCard
      n={1}
      title="Details"
      subtitle="Who the demo is for, and how many people work there. The demo scales what it finds in the sample to the whole company, assuming everyone works about the same."
    >
      <Field
        label="Report name"
        value={name}
        onChangeText={(v) => {
          setName(v);
          setError(null);
        }}
        placeholder="e.g. Company demo"
        autoCapitalize="sentences"
      />
      <Field
        label="Employees at the company (optional)"
        value={employees}
        onChangeText={(v) => setEmployees(v.replace(/[^\d,]/g, ''))}
        placeholder="e.g. 120"
        keyboardType="number-pad"
        hint="Without it, the demo uses a headcount from the data (such as an employee list) if there is one."
      />
      <Field
        label="Team sizes (optional)"
        value={teamSizes}
        onChangeText={setTeamSizes}
        placeholder="e.g. Sales 40, Support 25, Finance 8"
        autoCapitalize="words"
      />
      <SimplifiedToggle
        disabled={!!progress}
        note="The AI writes for a college student, then checks its own report and rewrites anything hard to follow. Numbers and evidence never change. Adds a short check at the end."
      />
    </StepCard>
  );

  const data = (
    <StepCard
      n={2}
      title="Choose data"
      subtitle="Works best with calendar, time-entry and booking exports for a few people on different teams, with their team and job title. Anything missing is inferred or noted in the report."
    >
      {folder ? (
        <View style={[styles.folderRow, { borderColor: c.inputBorder, backgroundColor: c.inputBg }]}>
          <Icon name="folder" color={c.primary} size={28} />
          <View style={styles.flex}>
            <Text style={[styles.folderName, { color: c.text }]} numberOfLines={1}>
              {folder.name}
            </Text>
            <Text style={[styles.meta, { color: c.mutedText }]}>
              {folder.files.length} {folder.files.length === 1 ? 'file' : 'files'}
            </Text>
          </View>
          <Pressable
            onPress={remove}
            disabled={running || !!checking}
            accessibilityRole="button"
            accessibilityLabel="Remove folder"
            hitSlop={10}
            style={styles.iconButton}
          >
            <Icon name="close" color={c.mutedText} size={18} />
          </Pressable>
        </View>
      ) : null}
      {folder && checking ? (
        <View style={styles.checkingRow}>
          <ActivityIndicator color={c.primary} size="small" />
          <Text style={[styles.meta, { color: c.mutedText }]}>{checking}</Text>
        </View>
      ) : null}
      {folder && fit?.ok && fit.trim ? (
        <View style={[styles.notice, { borderColor: c.primary }]} accessibilityLiveRegion="polite">
          <Text style={[styles.noticeTitle, { color: c.text }]}>Only part of this folder will be used</Text>
          <Text style={[styles.meta, { color: c.mutedText }]}>
            The folder has about {kTokens(fit.totalTokens)} tokens of data, and the demo can take {kTokens(DEMO_DATA_BUDGET)}.
          </Text>
          {describeTrim(fit.trim).map((line) => (
            <Text key={line} style={[styles.meta, { color: c.mutedText }]}>
              • {line}
            </Text>
          ))}
        </View>
      ) : null}
      {folder && fit && !fit.ok ? (
        <View style={[styles.notice, { borderColor: c.danger }]} accessibilityLiveRegion="polite">
          <Text style={[styles.noticeTitle, { color: c.danger }]}>This folder is too large for a demo</Text>
          <Text style={[styles.meta, { color: c.mutedText }]}>
            It has about {kTokens(fit.totalTokens)} tokens of data, and the demo can take {kTokens(DEMO_DATA_BUDGET)}. {fit.reason}{' '}
            Upload a smaller sample, such as a few people over a week or less, or use New audit for the full audit.
          </Text>
        </View>
      ) : null}
      {!folder ? (
        <AuditDropZone onChoose={choose} onDrop={drop} picking={picking} disabled={running} hint="A small sample works best." />
      ) : null}
    </StepCard>
  );

  const run = (
    <StepCard n={3} title="Run" subtitle="One pass with your AI model. Usually takes 3 to 8 minutes.">
      {error ? (
        <Text style={[styles.status, { color: c.danger }]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {running ? (
        <View style={styles.runBox}>
          <View accessibilityLiveRegion="polite">
            <StepRow tag={`Demo · ${formatTime(elapsed)}`} title={progress ?? ''} status="running" />
          </View>
          <GlassButton label="Cancel" variant="ghost" onPress={cancel} />
        </View>
      ) : (
        <GlassButton label="Run demo audit" onPress={start} disabled={!fit?.ok || !!checking || !demoAvailable} />
      )}
      {!folder && !running ? (
        <Text style={[styles.hint, { color: c.mutedText }]}>Choose the data in step 2 first.</Text>
      ) : null}
    </StepCard>
  );

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <PageHeader
          title="New audit" eyebrow="Audit"
          subtitle="Demo mode: a quick, single-pass audit for live demos. Upload almost any workplace data, even a day or two for one person, and it finds bottlenecks and improvement opportunities in a few minutes, with company-wide cost estimates scaled up from the sample."
          actions={headerActions}
        />

        {!demoAvailable ? (
          <Text style={[styles.status, styles.center, { color: c.danger }]}>
            The demo prompt (audit_process/demo_audit.md) was not found when this app was built.
          </Text>
        ) : null}

        <StepGrid details={details} data={data} run={run} />

        {result ? (
          <GlassCard style={styles.card}>
            <View style={styles.resultHead}>
              <View style={styles.flex}>
                <Text style={[styles.cardTitle, { color: c.text }]}>{result.blocked ? 'Demo stopped' : 'Demo report'}</Text>
                <Text style={[styles.meta, { color: c.mutedText }]}>
                  {result.name} · {result.model} · finished in {formatTime(result.seconds)}
                </Text>
              </View>
              <Badge label={result.blocked ? 'Stopped' : 'Finished'} tone={result.blocked ? 'red' : 'green'} />
            </View>
            <View style={styles.report}>
              <Markdown source={result.markdown} />
            </View>
            {loadNote ? (
              <Text style={[styles.meta, styles.loadNote, { color: loadNote.ok ? c.text : c.mutedText }]}>{loadNote.text}</Text>
            ) : null}
            {readNote ? <Text style={[styles.meta, styles.loadNote, { color: c.mutedText }]}>{readNote}</Text> : null}
            <View style={styles.actions}>
              {canDownload ? (
                <>
                  <GlassButton
                    label="Download PDF"
                    onPress={() => downloadMarkdown(result.markdown, result.name, 'pdf')}
                    style={styles.action}
                  />
                  <GlassButton
                    label="Markdown"
                    variant="ghost"
                    onPress={() => downloadMarkdown(result.markdown, result.name, 'md')}
                    style={styles.action}
                  />
                </>
              ) : null}
              {loadNote?.ok && onNavigate ? (
                <GlassButton label="Open Report" variant="ghost" onPress={() => onNavigate('report')} style={styles.action} />
              ) : null}
            </View>
          </GlassCard>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 40,
    width: '100%',
    maxWidth: PAGE_MAX_WIDTH,
    alignSelf: 'center',
  },
  card: { marginBottom: 18 },
  cardTitle: { fontFamily: fonts.body, fontSize: 17, fontWeight: '700' },
  resultHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  report: { marginTop: 8, marginBottom: 14 },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 12 },
  folderName: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  iconButton: { padding: 6 },
  meta: { fontFamily: fonts.body, fontSize: 12.5 },
  hint: { fontFamily: fonts.body, fontSize: 12.5, textAlign: 'center', marginTop: 8 },
  status: { fontFamily: fonts.body, fontSize: 14, marginBottom: 12 },
  center: { textAlign: 'center' },
  runBox: { gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1, flexBasis: 180 },
  loadNote: { marginBottom: 12 },
  checkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  notice: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4, marginTop: 12 },
  noticeTitle: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700' },
});
