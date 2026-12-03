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
import { demoAvailable, type DemoResult, runDemoAudit } from '../audit/demo/runDemo';
import { canDownload, downloadFiles } from '../audit/download';
import { useAiConfig } from '../settings/AiConfigContext';

const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Demo audit: a single-pass audit of a small sample (3–5 employees, one week)
 * that follows audit_process/demo_audit.md and shows the report on screen.
 */
export function DemoAuditScreen() {
  const { theme } = useTheme();
  const c = theme.colors;
  const { savedAi } = useAiConfig();

  const [name, setName] = useState('');
  const [folder, setFolder] = useState<AuditFolder | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<(DemoResult & { name: string }) | null>(null);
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
      if (!name.trim()) setName(picked.name);
    } catch (e) {
      setError(e instanceof FolderPickError ? e.message : "Couldn't open that folder. Try again.");
    } finally {
      setPicking(false);
    }
  };

  const remove = () => {
    releaseAuditFolder(folderRef.current);
    folderRef.current = null;
    setFolder(null);
    setError(null);
  };

  const start = async () => {
    if (!folder) return;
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
    setElapsed(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setProgress('Reading files…');
      const data = await readAuditFiles(folder.files, (done, total) => setProgress(`Reading files… ${done} of ${total}`));
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const out = await runDemoAudit({
        client,
        auditName,
        data,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult({ ...out, name: auditName });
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
          A quick, single-pass audit for live demos: 3–5 employees from different teams, one work week of calendar, time-entry
          and booking exports. The report appears here in a few minutes.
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
            Each employee needs a team label and a job title. Include submission dates on time entries for the late-entry check.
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
                disabled={running}
                accessibilityRole="button"
                accessibilityLabel="Remove folder"
                hitSlop={10}
                style={styles.iconButton}
              >
                <Icon name="close" color={c.mutedText} size={18} />
              </Pressable>
            </View>
          ) : (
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
          )}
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
          <GlassButton label="Run demo audit" onPress={start} disabled={!folder || !demoAvailable} />
        )}

        {result ? (
          <GlassCard style={[styles.card, styles.reportCard]}>
            <Text style={[styles.meta, { color: c.mutedText }]}>
              {result.name} · {result.model} · finished in {formatTime(result.seconds)}
            </Text>
            <View style={styles.report}>
              <Markdown source={result.markdown} />
            </View>
            {canDownload ? (
              <GlassButton
                label="Download report"
                variant="ghost"
                onPress={() =>
                  downloadFiles([{ name: 'demo_report.md', mimeType: 'text/markdown', content: result.markdown }], result.name)
                }
              />
            ) : null}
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
});
