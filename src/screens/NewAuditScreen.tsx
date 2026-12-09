import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassButton, GlassCard } from '../components/Glass';
import { PAGE_MAX_WIDTH, PageHeader } from '../components/PageHeader';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/Bars';
import { useToast } from '../components/Toast';
import { useEvidence } from '../evidence/EvidenceContext';
import { Field } from '../components/Field';
import { Icon } from '../components/Icon';
import { type AuditFolder, FolderPickError, pickAuditFolder, releaseAuditFolder } from '../audit/folderPicker';
import { MAX_AUDIT_FILES } from '../audit/folderPicker.types';
import { readAuditFiles, type ReadResult } from '../audit/readAuditFiles';
import { buildRunInfo } from '../audit/runInfo';
import { AuditRunError, createModelClient, estimateTokens } from '../audit/pipeline/modelClient';
import { runAuditPipeline, type StepStatus } from '../audit/pipeline/runPipeline';
import { STEPS, stepPrompt } from '../audit/pipeline/steps';
import { StepCard, StepGrid, StepRow, type StepRowStatus } from '../audit/ui/AuditUi';
import { AuditDropZone } from '../audit/ui/AuditDropZone';
import type { ReadDrop } from '../audit/ui/dropFiles';
import { canDownload, downloadFiles } from '../audit/download';
import { createDriveFolder, DriveError, driveAvailable, getDriveToken, preloadDrive, uploadToDrive } from '../audit/googleDrive';
import type { DriveFile, DriveFolder } from '../audit/googleDrive.types';
import { driveFolderId, googleDriveConfigured } from '../audit/googleConfig';
import { useAiConfig } from '../settings/AiConfigContext';
import { useSimplifiedReport } from '../settings/simplifiedReport';
import { SimplifiedToggle } from '../audit/ui/SimplifiedToggle';
import { EngineLimitsCard } from '../audit/ui/EngineLimitsCard';
import { Segmented } from '../components/Segmented';
import { describeStats, type ReadabilityStats, simplifyReport } from '../audit/simplify';
import { useDataFolder } from '../settings/DataFolderContext';
import { useReport } from '../report/ReportContext';
import type { TabName } from '../components/Sidebar';
import { findEngineFiles, readEngineFiles } from '../engine/detect';
import { runEngine } from '../engine/runEngine';
import { engineResultToReport } from '../engine/toReport';
import { EngineInputError } from '../engine/types';
import { auditResultsMarkdown } from '../audit/resultsReport';
import { downloadMarkdown, markdownFiles, rememberReportPdf, reportBaseName } from '../report/exportReport';
import { reportToMarkdown } from '../report/reportMarkdown';
import { importReport } from '../report/importReport';
import { reportFromJson } from '../report/mapReportJson';
import type { Report } from '../report/types';
import { ReportParseError } from '../report/parseReport';
import { buildTeamTimelines, stepOutput } from '../timelines/buildTeamTimelines';
import {
  type AuditCheckpoint,
  clearCheckpoint,
  folderFingerprint,
  loadCheckpoint,
  newCheckpoint,
  resumableClient,
  saveCheckpoint,
} from '../audit/pipeline/checkpoint';
import { useRunGuard } from '../audit/useRunGuard';
import { detectProvider } from '../aiProvider';

const PREVIEW_COUNT = 8;

type Status = { kind: 'success' | 'error'; message: string } | null;

/** Where a running audit is, shown while it works. */
type Progress = { message: string } | null;

/** A finished (or stopped) run: what each step did, its files, and where they ended up. */
interface Finished {
  name: string;
  steps: StepStatus[];
  /** Each saved phase's files, in order. */
  phases: { phase: number; files: DriveFile[]; savedToDrive: boolean }[];
  /** The run's Drive folder, once created. */
  driveFolder?: DriveFolder;
  /** Why some results aren't in Drive, if they aren't. */
  driveProblem?: string;
  /** Why the run stopped early, if it did. */
  error?: string;
  /** Set when the audit's report was loaded into the Report tab. */
  loadedReport?: string;
  /** With the Simplified report setting: what the readability checks changed. */
  readability?: string;
  /** True for a run of the on-device engine. */
  engine?: boolean;
  /** Why the report wasn't loaded into the Report tab, if it wasn't. */
  reportNote?: string;
  /** The audit's report, as Markdown, for the PDF / Markdown downloads. */
  report?: { markdown: string; title: string };
  /** True when the run's progress is saved on this device, so it can be resumed. */
  resumable?: boolean;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Start a new audit: name it and choose the folder of files to audit. */
export function NewAuditScreen({
  onNavigate,
  headerActions,
}: {
  onNavigate?: (tab: TabName) => void;
  /** Shown on the right of the title row (the Full audit / Demo toggle). */
  headerActions?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;

  const [name, setName] = useState('');
  const [folder, setFolder] = useState<AuditFolder | null>(null);
  const [picking, setPicking] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [progress, setProgress] = useState<Progress>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  /** An AI audit that stopped before finishing, saved on this device so it can be resumed. */
  const [paused, setPaused] = useState<AuditCheckpoint | null>(null);
  /** Why a running audit is waiting (connection lost, provider busy), if it is. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const { savedAi } = useAiConfig();
  const [simplifiedSetting] = useSimplifiedReport();
  const { folderUrl } = useDataFolder();
  const { setReport } = useReport();
  const toast = useToast();
  const { registerFiles } = useEvidence();
  /** The folder holds a normalized company export, so the on-device engine can run it. */
  const engineFiles = useMemo(() => (folder ? findEngineFiles(folder.files) : null), [folder]);
  // AI audit or Starstell engine. The engine needs its prepared export in the folder.
  const [method, setMethod] = useState<'ai' | 'engine'>('ai');
  const useEngine = method === 'engine';
  /** Files in the folder the engine won't read. */
  const ignoredByEngine = useMemo(() => {
    if (!folder || !engineFiles) return 0;
    const used = new Set(Object.values(engineFiles).map((f) => f!.path));
    return folder.files.filter((f) => !used.has(f.path) && !f.name.startsWith('.') && !f.path.includes('__MACOSX')).length;
  }, [folder, engineFiles]);

  // Results go to the Drive data folder from Settings when Drive is set up and the link is a Drive folder.
  const driveTarget = driveAvailable && googleDriveConfigured() && driveFolderId(folderUrl) ? folderUrl : null;
  useEffect(() => preloadDrive(), []);

  // An audit paused (or cut off by the app closing or the computer shutting down) waits here to be resumed.
  useEffect(() => {
    let live = true;
    void loadCheckpoint().then((cp) => {
      if (!live || !cp) return;
      setPaused(cp);
      toast(`The audit “${cp.auditName}” is paused. Resume it from New audit.`);
    });
    return () => {
      live = false;
    };
  }, [toast]);

  // Free web blob URLs when the folder is replaced or the screen goes away.
  const folderRef = useRef<AuditFolder | null>(null);
  useEffect(() => () => releaseAuditFolder(folderRef.current), []);

  /** Takes a folder from the picker or from files dropped on the page. */
  const load = async (get: () => Promise<AuditFolder | null>) => {
    setStatus(null);
    setPicking(true);
    try {
      const picked = await get();
      if (!picked) return;
      if (!picked.files.length) {
        setStatus({ kind: 'error', message: 'That folder has no files in it.' });
        return;
      }
      releaseAuditFolder(folderRef.current);
      folderRef.current = picked;
      setFolder(picked);
      if (!name.trim()) setName(picked.name);
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof FolderPickError ? e.message : "Couldn't open that folder. Try again.",
      });
    } finally {
      setPicking(false);
    }
  };

  const choose = () => load(pickAuditFolder);
  const drop = (read: ReadDrop) => {
    if (!running) void load(read);
  };

  const remove = () => {
    releaseAuditFolder(folderRef.current);
    folderRef.current = null;
    setFolder(null);
    setStatus(null);
  };

  /** Starts an audit, or resumes the paused one (`resume`) over the same folder. */
  const start = async (resume?: AuditCheckpoint) => {
    const auditName = resume ? resume.auditName : name.trim();
    if (!auditName) {
      setStatus({ kind: 'error', message: 'Give the audit a name.' });
      return;
    }
    if (!folder) return;
    // A resumed audit keeps the setting it started with.
    const simplified = resume ? !!resume.simplified : simplifiedSetting;
    const readability: ReadabilityStats[] = [];
    if (useEngine && !resume) {
      if (!engineFiles) {
        setStatus({ kind: 'error', message: 'This folder has no Starstell engine data. Choose a folder with it, or switch to AI audit.' });
        return;
      }
      await runEngineAudit(auditName);
      return;
    }
    if (!savedAi.apiKey.trim()) {
      setStatus({ kind: 'error', message: 'Add an AI API key in Settings before running an audit.' });
      return;
    }
    let client;
    try {
      client = createModelClient(savedAi.apiKey, savedAi.model);
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof AuditRunError ? e.message : 'Check the AI settings.' });
      return;
    }
    setStatus(null);
    setFinished(null);
    if (resume) setName(auditName);
    const startedAt = resume ? new Date(resume.startedAt) : new Date();
    let readData: ReadResult | undefined;
    const controller = new AbortController();
    abortRef.current = controller;
    const run: Finished = { name: auditName, steps: [], phases: [] };

    // Progress is saved on this device after every AI reply, so the audit can be resumed if it stops.
    // A new audit replaces any paused one.
    const cp: AuditCheckpoint = resume
      ? { ...resume, stoppedBecause: undefined }
      : newCheckpoint({ auditName, startedAt, client, folderName: folder.name, files: folder.files, simplified });
    let checkpointSaved = true;
    const persist = async () => {
      checkpointSaved = (await saveCheckpoint(cp)) && checkpointSaved;
    };
    await persist();
    setPaused(null);
    const aiClient = resumableClient(client, cp, {
      onWaiting: setWaiting,
      onSaved: (ok) => {
        checkpointSaved &&= ok;
      },
    });

    // Saves one phase's files: into the run's Drive folder (made on first use), or kept for later.
    // `key` names what is saved, so a resumed run doesn't upload it again.
    const savePhase = async (phase: number, files: DriveFile[], key = `phase ${phase}`) => {
      const entry = { phase, files, savedToDrive: false };
      run.phases.push(entry);
      if (cp.driveFolder && cp.savedToDrive.includes(key)) {
        run.driveFolder = cp.driveFolder;
        entry.savedToDrive = true;
        return;
      }
      if (!driveTarget || run.driveProblem) return;
      try {
        if (!run.driveFolder) {
          const stamp = startedAt.toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
          run.driveFolder = cp.driveFolder ?? (await createDriveFolder(driveTarget, `${auditName} — audit — ${stamp}`));
          cp.driveFolder = run.driveFolder;
        }
        await uploadToDrive(run.driveFolder.id, files);
        entry.savedToDrive = true;
        cp.savedToDrive.push(key);
        await persist();
      } catch (e) {
        // Keep going: the audit continues, and the results can be saved or downloaded at the end.
        run.driveProblem = e instanceof DriveError ? e.message : "Couldn't save to Google Drive.";
      }
    };

    try {
      // Sign in first, while this is still a button press: browsers block the popup later.
      if (driveTarget) {
        setProgress({ message: 'Signing in to Google…' });
        await getDriveToken();
      }

      setProgress({ message: 'Reading files…' });
      const data = await readAuditFiles(folder.files, (done, total) =>
        setProgress({ message: `Reading files… ${done} of ${total}` }),
      );
      readData = data;
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      // Lets evidence handles in the results (F3:R12) open their records.
      registerFiles(data.files);

      const result = await runAuditPipeline({
        client: aiClient,
        simplified,
        auditName,
        data,
        signal: controller.signal,
        onProgress: (message) => {
          setProgress({ message });
          const at = /^Phase \d+ · Step \d+/.exec(message);
          if (at) cp.lastStep = at[0];
        },
        onPhaseComplete: (phase, files) => savePhase(phase, files),
      });
      run.steps = result.steps;
      readability.push(...result.readability);
    } catch (e) {
      if (!controller.signal.aborted) {
        run.error =
          e instanceof AuditRunError || e instanceof DriveError || e instanceof FolderPickError
            ? e.message
            : 'The audit stopped because of an unexpected error.';
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
      setWaiting(null);
    }

    // Paused by the user, or stopped on an error: the progress so far stays saved for Resume.
    if (controller.signal.aborted || run.error) {
      cp.stoppedBecause = run.error;
      await persist();
      setPaused(checkpointSaved ? { ...cp } : null);
      run.resumable = checkpointSaved;
      if (controller.signal.aborted) {
        setStatus(
          checkpointSaved
            ? { kind: 'success', message: 'Audit paused. Resume it any time, even after closing the app or restarting the computer.' }
            : { kind: 'error', message: "Audit stopped. Its progress couldn't be saved on this device, so it will start over." },
        );
        return;
      }
    }

    if (!run.phases.length && !run.steps.length) {
      if (run.error) setStatus({ kind: 'error', message: run.error });
      return;
    }

    // Write the results up as a report: saved with the results, and loaded into the Report tab.
    if (run.phases.length && !controller.signal.aborted) {
      const markdown = auditResultsMarkdown(auditName, run.phases, run.steps);
      const title = `${auditName} audit report`;
      run.report = { markdown, title };
      try {
        setProgress({ message: 'Writing the report…' });
        await savePhase(run.phases[run.phases.length - 1].phase, markdownFiles(markdown, title), 'report');
        // Step 10 writes the report in the app's own layout: use it as it is, with no extra AI call.
        // Without it (Step 10 skipped or unreadable), the AI maps the whole results report instead.
        const phaseFiles = run.phases.flatMap((p) => p.files);
        let report: Report | null = null;
        const fromStep10 = stepOutput(phaseFiles, 10)?.report;
        if (fromStep10) {
          try {
            report = reportFromJson(fromStep10, `${title}.md`);
            report.client ??= auditName;
            report.reportDate ??= new Date().toISOString().slice(0, 10);
          } catch {
            report = null;
          }
        }
        const mappedFromResults = !report;
        if (!report) {
          if (estimateTokens(markdown.length) > 60_000) {
            run.reportNote = 'The results are too long to map into the Report tab; download the report instead.';
          } else {
            report = (
              await importReport(
                { kind: 'markdown', text: markdown, fileName: `${title}.md` },
                { client, onProgress: (message) => setProgress({ message }) },
              )
            ).report;
          }
        }
        if (report) {
          // Simplified report: one more check, of the report's own text.
          if (simplified) {
            const checked = await simplifyReport(client, report, {
              onProgress: (message) => setProgress({ message }),
            });
            report = checked.value;
            readability.push(checked.stats);
          }
          // Saved with the report: the run's steps, and the file records it cites (for Evidence and Evaluation).
          report.audit = buildRunInfo({
            kind: 'full',
            name: auditName,
            startedAt,
            model: savedAi.model.trim() || undefined,
            steps: run.steps.map((s) => ({ phase: s.phase, step: s.step, title: s.title, status: s.status, detail: s.reason })),
            data: readData,
            citedIn: [markdown, ...phaseFiles.map((f) => (typeof f.content === 'string' ? f.content : ''))],
          });
          // Team timelines, from Step 1's calendar layer and Step 4's hours by task type.
          const timelines = buildTeamTimelines(stepOutput(phaseFiles, 1), stepOutput(phaseFiles, 4));
          if (timelines) report.timelines = timelines;
          if (simplified) report.audit.simplified = true;
          // importReport keeps a PDF of the results for the PDF view; a report from Step 10 gets one made from it.
          if (!mappedFromResults) await rememberReportPdf(report);
          setReport(report);
          run.loadedReport = `Loaded into the Report tab: ${report.bottlenecks.length} bottlenecks across ${report.teams.length} teams.`;
        }
      } catch (e) {
        run.reportNote =
          e instanceof ReportParseError || e instanceof AuditRunError ? e.message : "The report couldn't be loaded into the Report tab.";
      } finally {
        setProgress(null);
      }
    }
    if (!driveTarget) {
      run.driveProblem = !driveAvailable
        ? 'Saving to Google Drive works in the web version for now.'
        : !googleDriveConfigured()
          ? 'Google Drive is not set up for this app yet (see GOOGLE_DRIVE_SETUP.md).'
          : 'Set a Google Drive data folder in Settings to save results there.';
    }
    if (!run.error) {
      // Finished: the saved progress (which holds the AI's replies) is no longer needed.
      await clearCheckpoint();
      setPaused(null);
    }
    run.readability = describeStats(readability);
    setFinished({ ...run });
    toast(run.error ? 'Audit stopped · progress saved' : run.loadedReport ? 'Audit finished · report loaded' : 'Audit finished');
  };

  const discardPaused = async () => {
    await clearCheckpoint();
    setPaused(null);
    setStatus(null);
    setFinished((f) => (f ? { ...f, resumable: false } : f));
  };

  /**
   * Runs the Starstell engine on the device: no AI model, no upload. The result
   * replaces the current report, and its full output can be downloaded or saved to Drive.
   */
  const runEngineAudit = async (auditName: string) => {
    if (!engineFiles) return;
    setStatus(null);
    setFinished(null);
    const run: Finished = { name: auditName, steps: [], phases: [], engine: true };
    const engineStartedAt = new Date();
    try {
      // Sign in first, while this is still a button press: browsers block the popup later.
      if (driveTarget) {
        setProgress({ message: 'Signing in to Google…' });
        await getDriveToken();
      }
      setProgress({ message: 'Reading files…' });
      const files = await readEngineFiles(engineFiles);
      const result = await runEngine(files, auditName, (message) => setProgress({ message }));
      run.steps = result.steps.map((s) => ({
        step: s.step,
        phase: s.phase,
        title: s.title,
        status: s.status,
        reason: s.detail,
        prompts: 0,
      }));
      const report = engineResultToReport(result, `${auditName} (Starstell engine)`);
      report.audit = buildRunInfo({
        kind: 'engine',
        name: auditName,
        startedAt: engineStartedAt,
        steps: result.steps.map((s) => ({ phase: s.phase, step: s.step, title: s.title, status: s.status, detail: s.detail })),
      });
      await rememberReportPdf(report);
      setReport(report);
      run.report = { markdown: reportToMarkdown(report), title: reportBaseName(report) };
      run.loadedReport =
        `Loaded into the report: ${report.bottlenecks.length} workflows for ${report.client}, ` +
        `about $${Math.round(report.totals.annualCost ?? 0).toLocaleString('en-US')} a year in labor.`;

      const outputs: DriveFile[] = [
        ...markdownFiles(run.report.markdown, run.report.title),
        { name: 'engine_result.json', mimeType: 'application/json', content: JSON.stringify(result, null, 2) },
      ];
      run.phases.push({ phase: 5, files: outputs, savedToDrive: false });
      if (driveTarget) {
        try {
          setProgress({ message: 'Saving to Google Drive…' });
          const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
          run.driveFolder = await createDriveFolder(driveTarget, `${auditName} — audit — ${stamp}`);
          await uploadToDrive(run.driveFolder.id, outputs);
          run.phases[0].savedToDrive = true;
        } catch (e) {
          run.driveProblem = e instanceof DriveError ? e.message : "Couldn't save to Google Drive.";
        }
      }
    } catch (e) {
      run.error =
        e instanceof EngineInputError
          ? `The company data has a problem: ${e.message}`
          : e instanceof DriveError
            ? e.message
            : 'The audit stopped because of an unexpected error.';
    } finally {
      setProgress(null);
    }
    if (!run.steps.length) {
      if (run.error) setStatus({ kind: 'error', message: run.error });
      return;
    }
    setFinished({ ...run });
    toast(run.loadedReport ? 'Audit finished · report loaded' : 'Audit finished');
  };

  /** Retries saving any phases that didn't reach Drive. Runs from a button press, so sign-in can open. */
  const saveRemaining = async () => {
    if (!finished || !driveTarget) return;
    const next: Finished = { ...finished, phases: finished.phases.map((p) => ({ ...p })), driveProblem: undefined };
    setProgress({ message: 'Saving to Google Drive…' });
    try {
      await getDriveToken();
      if (!next.driveFolder) {
        next.driveFolder = await createDriveFolder(driveTarget, `${next.name} — audit — ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}`);
      }
      for (const p of next.phases) {
        if (p.savedToDrive) continue;
        await uploadToDrive(next.driveFolder.id, p.files);
        p.savedToDrive = true;
      }
    } catch (e) {
      next.driveProblem = e instanceof DriveError ? e.message : "Couldn't save to Google Drive.";
    } finally {
      setProgress(null);
      setFinished(next);
    }
  };

  const cancel = () => abortRef.current?.abort();
  const running = progress !== null;
  useRunGuard(running);

  // Whether the paused audit can resume with the folder and AI model chosen now.
  const folderPrint = useMemo(() => (folder ? folderFingerprint(folder.files) : null), [folder]);
  const pausedFolderMatches = !!paused && folderPrint === paused.fingerprint;
  const provider = detectProvider(savedAi.apiKey);
  const currentModel = savedAi.model.trim() || provider?.defaultModel || '';
  const pausedModelMatches = !!paused && provider?.id === paused.provider && currentModel === paused.model;

  const totalSize = folder?.files.reduce((sum, f) => sum + f.size, 0) ?? 0;
  const truncated = (folder?.files.length ?? 0) >= MAX_AUDIT_FILES;

  const engineRun = useEngine;
  const liveRows = running && !engineRun ? liveStepRows(progress.message) : null;
  const finishedRows = finished?.steps.map(rowFromStatus) ?? [];
  const finishedCounted = finished?.steps.filter((s) => s.status !== 'skipped') ?? [];
  const finishedDone = finishedCounted.filter((s) => s.status === 'done').length;

  const details = (
    <StepCard n={1} title="Details" subtitle="Name the audit so you can find it later.">
      <Field
        label="Audit name"
        value={name}
        onChangeText={(v) => {
          setName(v);
          setStatus(null);
        }}
        placeholder="e.g. Q3 operations review"
        autoCapitalize="sentences"
      />
      <View style={styles.methodRow}>
        <Text style={[styles.methodLabel, { color: c.text }]}>Run with</Text>
        <Segmented
          label="Run the audit with"
          options={[
            { key: 'ai', label: 'AI audit' },
            { key: 'engine', label: 'Starstell engine' },
          ]}
          value={method}
          onChange={(m) => {
            setMethod(m);
            setStatus(null);
          }}
          disabled={running}
        />
      </View>
      {useEngine ? (
        <EngineLimitsCard
          status={
            !folder
              ? null
              : !engineFiles
                ? { tone: 'warn', text: 'The chosen folder has no engine data, so the engine can’t run on it. Switch to AI audit, or choose a folder with the files above.' }
                : ignoredByEngine
                  ? { tone: 'warn', text: `Engine data found. ${ignoredByEngine} other ${ignoredByEngine === 1 ? 'file' : 'files'} in this folder will be ignored.` }
                  : { tone: 'ok', text: 'Engine data found in the chosen folder.' }
          }
        />
      ) : null}
      <SimplifiedToggle
        disabled={useEngine || running}
        note={useEngine ? 'Not used by the Starstell engine: it runs on this device without AI.' : undefined}
      />
    </StepCard>
  );

  const data = (
    <StepCard n={2} title="Choose data" subtitle="Every file inside the folder, including subfolders, is included.">
      {folder ? (
        <View>
          <View style={[styles.folderRow, { borderColor: c.inputBorder, backgroundColor: c.inputBg }]}>
            <Icon name="folder" color={c.primary} size={28} />
            <View style={styles.flex}>
              <Text style={[styles.folderName, { color: c.text }]} numberOfLines={1}>
                {folder.name}
              </Text>
              <Text style={[styles.meta, { color: c.mutedText }]}>
                {folder.files.length}
                {truncated ? '+' : ''} {folder.files.length === 1 ? 'file' : 'files'} · {formatBytes(totalSize)}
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

          <View style={styles.fileList}>
            {folder.files.slice(0, PREVIEW_COUNT).map((f) => (
              <View key={f.path} style={styles.fileRow}>
                <Text style={[styles.filePath, { color: c.text }]} numberOfLines={1}>
                  {f.path}
                </Text>
                <Text style={[styles.meta, { color: c.mutedText }]}>{formatBytes(f.size)}</Text>
              </View>
            ))}
            {folder.files.length > PREVIEW_COUNT ? (
              <Text style={[styles.meta, { color: c.mutedText }]}>and {folder.files.length - PREVIEW_COUNT} more</Text>
            ) : null}
          </View>

          {engineFiles && !useEngine ? (
            <View style={[styles.engineNote, { borderColor: c.primary }]}>
              <Text style={[styles.engineNoteTitle, { color: c.text }]}>Starstell engine data found</Text>
              <Text style={[styles.meta, { color: c.mutedText }]}>
                This folder has {Object.keys(engineFiles).sort().join(', ')}. The AI audit reads every file. To compute the audit from
                these files on this device instead, choose Starstell engine in step 1.
              </Text>
            </View>
          ) : null}

          <GlassButton label="Choose a different folder" variant="ghost" onPress={choose} loading={picking} disabled={running} />
        </View>
      ) : (
        <AuditDropZone
          onChoose={choose}
          onDrop={drop}
          picking={picking}
          disabled={running}
          hint="Files are read on this device."
        />
      )}
    </StepCard>
  );

  const run = (
    <StepCard
      n={3}
      title="Run"
      subtitle={
        useEngine
          ? 'Runs the Starstell engine on this device. No AI key is needed. The result replaces the current report.'
          : driveTarget
            ? 'Runs every step that has a prompt, one at a time, and saves to a new folder in your Google Drive data folder after each phase.'
            : canDownload
              ? 'Results can be downloaded when the audit finishes. Set a Google Drive data folder in Settings to save them there.'
              : 'Saving results works in the web version for now.'
      }
    >
      {status ? (
        <Text
          style={[styles.status, { color: status.kind === 'success' ? c.success : c.danger }]}
          accessibilityLiveRegion="polite"
        >
          {status.message}
        </Text>
      ) : null}
      {running ? (
        engineRun ? (
          <GlassButton label="Cancel" variant="ghost" onPress={cancel} />
        ) : (
          <GlassButton label="Pause" variant="ghost" onPress={cancel} accessibilityLabel="Pause the audit. You can resume it later." />
        )
      ) : (
        <GlassButton
          label={paused ? 'Start a new audit' : 'Start audit'}
          onPress={() => start()}
          disabled={!folder || (useEngine && !engineFiles)}
        />
      )}
      {paused && !running && folder ? (
        <Text style={[styles.hint, { color: c.mutedText }]}>Starting a new audit replaces the paused one.</Text>
      ) : null}
      {!folder && !running ? (
        <Text style={[styles.hint, { color: c.mutedText }]}>Choose the data in step 2 first.</Text>
      ) : null}
    </StepCard>
  );

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <PageHeader
          title="New audit"
          subtitle="Choose the folder of files you want audited. Files are read on this device."
          actions={headerActions}
        />

        {paused && !running ? (
          <GlassCard style={styles.card}>
            <View style={styles.resultHead}>
              <View style={styles.flex}>
                <Text style={[styles.cardTitle, { color: c.text }]}>Paused audit</Text>
                <Text style={[styles.meta, { color: c.mutedText }]} numberOfLines={1}>
                  {paused.auditName} · {paused.providerLabel} {paused.model}
                </Text>
              </View>
              <Badge label="Paused" tone="amber" />
            </View>
            <Text style={[styles.resultText, { color: c.text }]}>
              {paused.lastStep ? `Stopped at ${paused.lastStep}` : 'Stopped before the first step finished'}, last saved{' '}
              {new Date(paused.updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.{' '}
              {Object.keys(paused.replies).length} AI {Object.keys(paused.replies).length === 1 ? 'reply is' : 'replies are'} saved
              on this device, so resuming picks up where it stopped without paying for them again.
            </Text>
            {paused.stoppedBecause ? (
              <Text style={[styles.resultText, { color: c.mutedText }]}>It stopped because: {paused.stoppedBecause}</Text>
            ) : null}
            {!pausedFolderMatches ? (
              <Text style={[styles.resultText, { color: c.mutedText }]}>
                {folder
                  ? `The folder chosen above doesn't match this audit's data. To resume, choose the same folder: “${paused.folderName}” (${paused.fileCount} files).`
                  : `To resume, choose the same folder again: “${paused.folderName}” (${paused.fileCount} files).`}
              </Text>
            ) : null}
            {!pausedModelMatches ? (
              <Text style={[styles.resultText, { color: c.mutedText }]}>
                This audit ran on {paused.providerLabel} {paused.model}. Set that key and model in Settings to resume it; another model
                would have to start over.
              </Text>
            ) : null}
            <View style={styles.resultActions}>
              {pausedFolderMatches ? (
                <GlassButton
                  label="Resume audit"
                  onPress={() => start(paused)}
                  disabled={!pausedModelMatches}
                  style={styles.action}
                />
              ) : (
                <GlassButton label={`Choose “${paused.folderName}”`} onPress={choose} loading={picking} style={styles.action} />
              )}
              <GlassButton label="Discard" variant="ghost" onPress={discardPaused} style={styles.action} />
            </View>
          </GlassCard>
        ) : null}

        <StepGrid details={details} data={data} run={run} />

        {running ? (
          <GlassCard style={styles.card}>
            <View style={styles.resultHead}>
              <View style={styles.flex}>
                <Text style={[styles.cardTitle, { color: c.text }]}>Audit progress</Text>
                <Text style={[styles.meta, { color: c.mutedText }]} numberOfLines={1}>
                  {name.trim() || folder?.name}
                </Text>
              </View>
              <Badge label={waiting ? 'Waiting' : 'Running'} tone={waiting ? 'amber' : 'teal'} />
            </View>
            {waiting ? (
              <Text style={[styles.resultText, { color: c.warn }]} accessibilityLiveRegion="polite">
                {waiting}
              </Text>
            ) : null}
            {liveRows ? (
              <View style={styles.bar}>
                <ProgressBar value={liveRows.value} label={`${liveRows.done} of ${liveRows.total} steps done`} />
                <Text style={[styles.meta, { color: c.mutedText }]}>
                  {liveRows.done} of {liveRows.total} steps done
                </Text>
              </View>
            ) : null}
            <View style={styles.progressRow} accessibilityLiveRegion="polite">
              <ActivityIndicator color={c.primary} size="small" />
              <Text style={[styles.progressText, { color: c.text }]}>{progress?.message}</Text>
            </View>
            {liveRows ? (
              <View style={styles.stepList}>
                {liveRows.rows.map((r) => (
                  <StepRow key={r.key} tag={r.tag} title={r.title} status={r.status} />
                ))}
              </View>
            ) : null}
          </GlassCard>
        ) : null}

        {finished ? (
          <GlassCard style={styles.card}>
            <View style={styles.resultHead}>
              <View style={styles.flex}>
                <Text style={[styles.cardTitle, { color: c.text }]}>{finished.error ? 'Audit stopped' : 'Audit finished'}</Text>
                <Text style={[styles.meta, { color: c.mutedText }]} numberOfLines={1}>
                  {finished.name}
                  {finished.engine ? ' · Starstell engine' : ''}
                </Text>
              </View>
              <Badge label={finished.error ? 'Stopped' : 'Finished'} tone={finished.error ? 'red' : 'green'} />
            </View>
            {finished.error ? <Text style={[styles.resultText, { color: c.danger }]}>{finished.error}</Text> : null}
            {finished.error && finished.resumable ? (
              <Text style={[styles.resultText, { color: c.mutedText }]}>
                Its progress is saved on this device. Fix the problem, then use Resume audit above to continue from where it stopped.
              </Text>
            ) : null}

            {finishedCounted.length ? (
              <View style={styles.bar}>
                <ProgressBar
                  value={finishedDone / finishedCounted.length}
                  color={finished.error ? c.danger : c.good}
                  label={`${finishedDone} of ${finishedCounted.length} steps done`}
                />
                <Text style={[styles.meta, { color: c.mutedText }]}>
                  {finishedDone} of {finishedCounted.length} steps done
                </Text>
              </View>
            ) : null}

            {finishedRows.length ? (
              <View style={styles.stepList}>
                {finishedRows.map((r) => (
                  <StepRow key={r.key} tag={r.tag} title={r.title} detail={r.detail} status={r.status} />
                ))}
              </View>
            ) : null}

            <View style={styles.notes}>
              {finished.loadedReport ? (
                <Text style={[styles.resultText, { color: c.text }]}>{finished.loadedReport}</Text>
              ) : null}
              {finished.readability ? (
                <Text style={[styles.resultText, { color: c.mutedText }]}>{finished.readability}</Text>
              ) : null}
              {finished.reportNote ? (
                <Text style={[styles.resultText, { color: c.mutedText }]}>Not loaded into the Report tab: {finished.reportNote}</Text>
              ) : null}
              {finished.phases.length && !finished.engine ? (
                <Text style={[styles.resultText, { color: c.mutedText }]}>
                  Saved after {[...new Set(finished.phases.map((p) => p.phase))].map((n) => `Phase ${n}`).join(', ')}
                  {finished.phases.every((p) => p.savedToDrive) ? ' to Google Drive.' : '.'}
                </Text>
              ) : null}
              {finished.driveProblem ? (
                <Text style={[styles.resultText, { color: c.mutedText }]}>Not saved to Drive: {finished.driveProblem}</Text>
              ) : null}
            </View>

            <View style={styles.resultActions}>
              {finished.report && canDownload ? (
                <>
                  <GlassButton
                    label="Download report (PDF)"
                    onPress={() => downloadMarkdown(finished.report!.markdown, finished.report!.title, 'pdf')}
                    style={styles.action}
                  />
                  <GlassButton
                    label="Markdown"
                    variant="ghost"
                    onPress={() => downloadMarkdown(finished.report!.markdown, finished.report!.title, 'md')}
                    style={styles.action}
                  />
                </>
              ) : null}
              {finished.loadedReport && onNavigate ? (
                <>
                  <GlassButton label="Open Report" variant="ghost" onPress={() => onNavigate('report')} style={styles.action} />
                  <GlassButton label="Open Dashboard" variant="ghost" onPress={() => onNavigate('home')} style={styles.action} />
                </>
              ) : null}
              {finished.driveFolder ? (
                <GlassButton
                  label="Open in Drive"
                  onPress={() => Linking.openURL(finished.driveFolder!.url).catch(() => {})}
                  style={styles.action}
                />
              ) : null}
              {driveTarget && finished.phases.some((p) => !p.savedToDrive) ? (
                <GlassButton label="Save to Drive" onPress={saveRemaining} disabled={running} style={styles.action} />
              ) : null}
              {canDownload && finished.phases.length ? (
                <GlassButton
                  label="Download all results"
                  variant="ghost"
                  onPress={() => downloadFiles(finished.phases.flatMap((p) => p.files), finished.name)}
                  style={styles.action}
                />
              ) : null}
            </View>
          </GlassCard>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type Row = { key: string; tag: string; title: string; detail?: string; status: StepRowStatus };

function rowFromStatus(s: StepStatus): Row {
  const prompts = s.prompts ? `${s.prompts} prompt${s.prompts === 1 ? '' : 's'}` : '';
  return {
    key: String(s.step),
    tag: `Phase ${s.phase} · Step ${s.step}`,
    title: s.title,
    detail: [prompts, s.reason].filter(Boolean).join(' · ') || undefined,
    status: s.status,
  };
}

/**
 * Step rows while the AI pipeline runs, read from its progress message
 * ("Phase 2 · Step 4 · …" or "Saving Phase 2…"). Steps run in order and the run
 * stops at the first failure, so steps before the current one are done; steps
 * without a prompt are always skipped. Before the pipeline starts (signing in,
 * reading files) every step is waiting. Returns null for other messages (such as
 * writing the report), when the step states aren't known from the message.
 */
function liveStepRows(message: string): { rows: Row[]; done: number; total: number; value: number } | null {
  let current = -1;
  let finishedThrough = 0;
  const step = /^Phase (\d+) · Step (\d+)\b/.exec(message);
  const saving = /^Saving Phase (\d+)/.exec(message);
  if (step) {
    current = STEPS.findIndex((d) => d.step === Number(step[2]));
    finishedThrough = current;
  } else if (saving) {
    const phase = Number(saving[1]);
    finishedThrough = STEPS.reduce((last, d, i) => (d.phase <= phase ? i + 1 : last), 0);
  } else if (!/^(Signing in|Reading files)/.test(message)) {
    return null;
  }
  if (step && current < 0) return null;
  const rows: Row[] = STEPS.map((d, i) => ({
    key: String(d.step),
    tag: `Phase ${d.phase} · Step ${d.step}`,
    title: d.title,
    status: !stepPrompt(d) ? 'skipped' : i === current ? 'running' : i < finishedThrough ? 'done' : 'waiting',
  }));
  const total = rows.filter((r) => r.status !== 'skipped').length;
  const done = rows.filter((r) => r.status === 'done').length;
  return { rows, done, total, value: total ? done / total : 0 };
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
  folderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  folderName: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  iconButton: { padding: 6 },
  fileList: { gap: 6, marginTop: 12, marginBottom: 14, paddingHorizontal: 4 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  filePath: { flex: 1, fontFamily: fonts.body, fontSize: 13 },
  meta: { fontFamily: fonts.body, fontSize: 12.5 },
  hint: { fontFamily: fonts.body, fontSize: 12.5, textAlign: 'center', marginTop: 8 },
  status: { fontFamily: fonts.body, fontSize: 14, marginBottom: 12 },
  resultHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  bar: { gap: 6, marginBottom: 14 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  progressText: { fontFamily: fonts.body, fontSize: 14, flexShrink: 1 },
  stepList: { gap: 8, marginBottom: 14 },
  notes: { marginTop: 2 },
  resultText: { fontFamily: fonts.body, fontSize: 14, marginBottom: 8 },
  resultActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 },
  action: { flexGrow: 1, flexBasis: 180 },
  engineNote: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4, marginBottom: 14 },
  methodRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  methodLabel: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700' },
  engineNoteTitle: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700' },
});
