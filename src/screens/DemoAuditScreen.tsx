import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassButton, GlassCard } from '../components/Glass';
import { Field } from '../components/Field';
import { Icon } from '../components/Icon';
import { Markdown } from '../components/Markdown';
import { type AuditFolder, FolderPickError, pickAuditFolder, releaseAuditFolder } from '../audit/folderPicker';
import { readAuditFiles } from '../audit/readAuditFiles';
import { AuditRunError, createModelClient } from '../audit/pipeline/modelClient';
import { DEMO_DATA_BUDGET, demoAvailable, type DemoResult, describeTrim, prepareDemoData, runDemoAudit } from '../audit/demo/runDemo';
import type { FitResult } from '../audit/demo/trimToBudget';
import { canDownload } from '../audit/download';
import { downloadMarkdown } from '../report/exportReport';
import { importReport } from '../report/importReport';
import { ReportParseError } from '../report/parseReport';
import { useReport } from '../report/ReportContext';
import type { TabName } from '../components/Sidebar';
import { useAiConfig } from '../settings/AiConfigContext';

const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const kTokens = (t: number) => `${Math.round(t / 1000).toLocaleString('en-US')}K`;

/**
 * Demo audit: a single-pass audit of a small sample of almost any workplace data
 * that follows audit_process/demo_audit.md and shows the report on screen.
 */
export function DemoAuditScreen({ onNavigate }: { onNavigate?: (tab: TabName) => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { savedAi } = useAiConfig();
  const { setReport } = useReport();
  /** Whether the demo's report was loaded into the Report tab, or why not. */
  const [loadNote, setLoadNote] = useState<{ ok: boolean; text: string } | null>(null);

  const [name, setName] = useState('');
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

  const choose = async () => {
    setError(null);
    setPicking(true);
    try {
      const picked = await pickAuditFolder();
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
    setElapsed(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setProgress('Starting…');
      const out = await runDemoAudit({
        client,
        auditName,
        data: fit.data,
        trim: fit.trim,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult({ ...out, name: auditName });
      // Load the report into the Report tab (the AI maps it into the report layout).
      if (!out.blocked && !controller.signal.aborted) {
        try {
          const imported = await importReport(
            { kind: 'markdown', text: out.markdown, fileName: `${auditName} demo report.md` },
            { client, onProgress: setProgress, signal: controller.signal },
          );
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

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.scroll, result && !result.blocked && styles.scrollWide]} keyboardShouldPersistTaps="handled">
        <Text style={[styles.title, { color: c.text }]}>Demo audit</Text>
        <Text style={[styles.subtitle, { color: c.mutedText }]}>
          A quick, single-pass audit for live demos. Upload almost any workplace data, even a day or two for one person, and it
          finds bottlenecks and improvement opportunities with illustrative costs. The report appears here in a few minutes.
        </Text>

        {!demoAvailable ? (
          <Text style={[styles.status, { color: c.danger }]}>
            The demo prompt (audit_process/demo_audit.md) was not found when this app was built.
          </Text>
        ) : null}

        <GlassCard style={styles.card}>
          <Text style={[styles.cardTitle, { color: c.text }]}>Sample data</Text>
          <Field
            label="Client or demo name"
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            placeholder="e.g. Acme procurement demo"
            autoCapitalize="sentences"
          />
          <Text style={[styles.cardSubtitle, { color: c.mutedText }]}>
            Works best with calendar, time-entry and booking exports for a few people on different teams, with their team and job
            title. Anything missing is inferred or noted in the report.
          </Text>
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
            <Pressable
              onPress={choose}
              disabled={picking || running}
              accessibilityRole="button"
              accessibilityLabel="Choose the sample data folder"
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.drop,
                { borderColor: pressed || hovered ? c.primary : c.inputBorder, backgroundColor: c.inputBg },
              ]}
            >
              <Icon name="folder" color={c.primary} size={36} />
              <Text style={[styles.dropTitle, { color: c.text }]}>{picking ? 'Opening…' : 'Choose a folder'}</Text>
            </Pressable>
          ) : null}
        </GlassCard>

        {error ? (
          <Text style={[styles.status, { color: c.danger }]} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        {running ? (
          <>
            <View style={styles.progressRow} accessibilityLiveRegion="polite">
              <ActivityIndicator color={c.primary} />
              <Text style={[styles.progressText, { color: c.text }]}>
                {progress} · {formatTime(elapsed)}
              </Text>
            </View>
            <GlassButton label="Cancel" variant="ghost" onPress={cancel} />
          </>
        ) : (
          <GlassButton label="Run demo audit" onPress={start} disabled={!fit?.ok || !!checking || !demoAvailable} />
        )}

        {result ? (
          <GlassCard style={[styles.card, styles.reportCard]}>
            <Text style={[styles.meta, { color: c.mutedText }]}>
              {result.name} · {result.model} · finished in {formatTime(result.seconds)}
            </Text>
            <View style={styles.report}>
              <Markdown source={result.markdown} />
            </View>
            {loadNote ? (
              <Text style={[styles.meta, styles.loadNote, { color: loadNote.ok ? c.text : c.mutedText }]}>{loadNote.text}</Text>
            ) : null}
            <View style={styles.actions}>
              {canDownload ? (
                <>
                  <GlassButton
                    label="Download PDF"
                    onPress={() => downloadMarkdown(result.markdown, `${result.name} demo report`, 'pdf')}
                    style={styles.flex}
                  />
                  <GlassButton
                    label="Markdown"
                    variant="ghost"
                    onPress={() => downloadMarkdown(result.markdown, `${result.name} demo report`, 'md')}
                    style={styles.flex}
                  />
                </>
              ) : null}
              {loadNote?.ok && onNavigate ? (
                <GlassButton label="Open Report" variant="ghost" onPress={() => onNavigate('report')} style={styles.flex} />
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
    paddingBottom: 32,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  scrollWide: { maxWidth: 900 },
  title: { fontFamily: fonts.display, fontSize: 32, letterSpacing: 1 },
  subtitle: { fontFamily: fonts.body, fontSize: 14, marginTop: 4, marginBottom: 20 },
  card: { marginBottom: 18 },
  reportCard: { marginTop: 18 },
  report: { marginTop: 8, marginBottom: 14 },
  cardTitle: { fontFamily: fonts.body, fontSize: 19, fontWeight: '700', marginBottom: 12 },
  cardSubtitle: { fontFamily: fonts.body, fontSize: 13, marginBottom: 12 },
  drop: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 24,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 14,
  },
  dropTitle: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 12 },
  folderName: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  iconButton: { padding: 6 },
  meta: { fontFamily: fonts.body, fontSize: 12.5 },
  status: { fontFamily: fonts.body, fontSize: 14, textAlign: 'center', marginBottom: 12 },
  progressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 12 },
  progressText: { fontFamily: fonts.body, fontSize: 14, flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  loadNote: { marginBottom: 12 },
  checkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  notice: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4, marginTop: 12 },
  noticeTitle: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700' },
});
