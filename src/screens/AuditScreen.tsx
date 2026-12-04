import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Segmented } from '../components/Segmented';
import type { AuditPage } from '../audit/auditPages';
import { AuditHistoryPage } from '../audit/pages/AuditHistoryPage';
import { AuditEvidencePage } from '../audit/pages/AuditEvidencePage';
import { AuditEvaluationPage } from '../audit/pages/AuditEvaluationPage';
import { NewAuditScreen } from './NewAuditScreen';
import { DemoAuditScreen } from './DemoAuditScreen';
import type { TabName } from '../components/Sidebar';

type Mode = 'full' | 'demo';
const MODES: { key: Mode; label: string }[] = [
  { key: 'full', label: 'Full audit' },
  { key: 'demo', label: 'Demo' },
];

/** Audit section: shows the audit page chosen in the sidebar dropdown. */
export function AuditScreen({
  page,
  onNavigate,
  onAuditPage,
  fullAuditRequest = 0,
}: {
  page: AuditPage;
  /** Goes up each time another page asks for the full audit (e.g. a demo report's "Start full audit"). */
  fullAuditRequest?: number;
  onNavigate?: (tab: TabName) => void;
  onAuditPage?: (page: AuditPage) => void;
}) {
  const openReport = () => onNavigate?.('report');
  const startAudit = () => onAuditPage?.('new');
  const [mode, setMode] = useState<Mode>('full');
  const [seenRequest, setSeenRequest] = useState(fullAuditRequest);
  if (fullAuditRequest !== seenRequest) {
    setSeenRequest(fullAuditRequest);
    setMode('full');
  }
  const toggle = <Segmented label="Audit mode" options={MODES} value={mode} onChange={setMode} />;
  const isNew = page === 'new';

  return (
    <>
      {/* Both stay mounted so a chosen folder or finished report survives switching modes and pages. */}
      <View style={[styles.flex, !(isNew && mode === 'full') && styles.hidden]}>
        <NewAuditScreen onNavigate={onNavigate} headerActions={toggle} />
      </View>
      <View style={[styles.flex, !(isNew && mode === 'demo') && styles.hidden]}>
        <DemoAuditScreen onNavigate={onNavigate} headerActions={toggle} />
      </View>
      {page === 'history' ? <AuditHistoryPage onStartAudit={startAudit} onOpenReport={openReport} /> : null}
      {page === 'evidence' ? <AuditEvidencePage onStartAudit={startAudit} onOpenReport={openReport} /> : null}
      {page === 'evaluation' ? <AuditEvaluationPage /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hidden: { display: 'none' },
});
