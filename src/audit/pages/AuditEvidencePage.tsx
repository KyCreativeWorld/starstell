import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { GlassCard } from '../../components/Glass';
import { PageHeader } from '../../components/PageHeader';
import { NoReportPanel } from '../../components/NoReportPanel';
import { Badge } from '../../components/ui/Badge';
import { EvidenceChip, EvidenceText } from '../../evidence/EvidenceChip';
import { useEvidence } from '../../evidence/EvidenceContext';
import { useReport } from '../../report/ReportContext';
import { citedExcerpts, citedIds } from '../reportCitations';
import { auditPageStyles as page } from './styles';

interface RegistryRow {
  id: string;
  kind: 'Engine record' | 'File record';
  title: string;
  detail: string;
  cited: boolean;
}

const PAGE = 100;

/** Audit › Evidence: every evidence record of the loaded report, and the report sentences that cite them. */
export function AuditEvidencePage({ onOpenReport, onStartAudit }: { onOpenReport: () => void; onStartAudit: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const { open } = useEvidence();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);

  const rows = useMemo<RegistryRow[]>(() => {
    if (!report) return [];
    const cited = new Set(citedIds(report).map((x) => x.toUpperCase()));
    const out: RegistryRow[] = [];
    for (const e of Object.values(report.engine?.evidence ?? {})) {
      const count = typeof e.metrics.event_count === 'number' ? e.metrics.event_count : e.event_ids.length;
      out.push({
        id: e.id,
        kind: 'Engine record',
        title: e.title,
        detail: count ? `${count} source event${count === 1 ? '' : 's'}` : 'Summary record',
        cited: cited.has(e.id.toUpperCase()),
      });
    }
    for (const [id, r] of Object.entries(report.audit?.records ?? {})) {
      out.push({
        id,
        kind: 'File record',
        title: r.file.split('/').pop() ?? r.file,
        detail: r.text.length > 90 ? `${r.text.slice(0, 90)}…` : r.text,
        cited: true,
      });
    }
    return out;
  }, [report]);

  const excerpts = useMemo(() => (report ? citedExcerpts(report) : []), [report]);

  if (!report) {
    return (
      <ScrollView contentContainerStyle={page.scroll}>
        <PageHeader title="Evidence" />
        <NoReportPanel what="This page lists the evidence behind a report's findings." onUpload={onOpenReport} onAudit={onStartAudit} />
      </ScrollView>
    );
  }

  const q = query.trim().toLowerCase();
  const filtered = q ? rows.filter((r) => `${r.id} ${r.title} ${r.detail}`.toLowerCase().includes(q)) : rows;
  const reason = report.engine
    ? undefined
    : report.audit
      ? 'This audit’s report doesn’t cite any file records.'
      : 'Uploaded reports don’t carry their evidence records. Run an audit in the app to see them here.';

  return (
    <ScrollView contentContainerStyle={page.scroll} keyboardShouldPersistTaps="handled">
      <PageHeader
        title="Evidence"
        subtitle={`${rows.length} record${rows.length === 1 ? '' : 's'} · ${excerpts.length} cited passage${excerpts.length === 1 ? '' : 's'} in the report`}
      />

      <GlassCard style={page.card}>
        <View style={styles.registryHead}>
          <Text style={[page.cardTitle, styles.flex, { color: c.text }]}>Evidence registry</Text>
          {rows.length ? (
            <TextInput
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                setShown(PAGE);
              }}
              placeholder="Filter by ID, file or text"
              placeholderTextColor={c.placeholder}
              accessibilityLabel="Filter evidence"
              autoCorrect={false}
              autoCapitalize="none"
              style={[styles.search, { color: c.text, backgroundColor: c.inputBg, borderColor: c.inputBorder }]}
            />
          ) : null}
        </View>
        {!rows.length ? (
          <Text style={[page.body, { color: c.mutedText }]}>Not available. {reason}</Text>
        ) : (
          <View>
            {wide ? (
              <View style={[page.row, { borderBottomColor: c.glassBorder }]}>
                <Text style={[page.headCell, styles.idCol, { color: c.mutedText }]}>ID</Text>
                <Text style={[page.headCell, styles.kindCol, { color: c.mutedText }]}>Kind</Text>
                <Text style={[page.headCell, styles.flex2, { color: c.mutedText }]}>Record</Text>
                <Text style={[page.headCell, styles.flex3, { color: c.mutedText }]}>Detail</Text>
              </View>
            ) : null}
            {filtered.slice(0, shown).map((r) => (
              <Pressable
                key={r.id}
                onPress={() => open(r.id)}
                accessibilityRole="button"
                accessibilityLabel={`Open evidence ${r.id}: ${r.title}`}
                style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
                  page.row,
                  !wide && styles.stacked,
                  { borderBottomColor: c.glassBorder, backgroundColor: hovered || pressed ? c.inputBg : 'transparent' },
                ]}
              >
                <View style={wide ? styles.idCol : undefined}>
                  <EvidenceChip id={r.id} />
                </View>
                <View style={wide ? styles.kindCol : undefined}>
                  <Badge label={r.cited ? r.kind : `${r.kind} · not cited`} tone={r.kind === 'File record' ? 'teal' : r.cited ? 'green' : 'muted'} />
                </View>
                <Text numberOfLines={2} style={[page.cell, wide && styles.flex2, styles.bold, { color: c.text }]}>
                  {r.title}
                </Text>
                <Text numberOfLines={2} style={[page.cell, wide && styles.flex3, { color: c.mutedText }]}>
                  {r.detail}
                </Text>
              </Pressable>
            ))}
            {!filtered.length ? <Text style={[page.empty, { color: c.mutedText }]}>No records match.</Text> : null}
            {filtered.length > shown ? (
              <Pressable onPress={() => setShown((n) => n + PAGE)} accessibilityRole="button" style={styles.more}>
                <Text style={[styles.moreText, { color: c.primary }]}>Show more ({filtered.length - shown} left)</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </GlassCard>

      <GlassCard style={page.card}>
        <Text style={[page.cardTitle, { color: c.text }]}>Cited in the report</Text>
        <Text style={[page.cardSub, { color: c.mutedText }]}>Passages from the report that point to evidence. Tap an ID to see the record.</Text>
        {!excerpts.length ? (
          <Text style={[page.body, { color: c.mutedText }]}>Not available. The report text doesn’t cite evidence IDs.</Text>
        ) : (
          excerpts.slice(0, 200).map((x, i) => (
            <View key={i} style={[styles.excerpt, { borderLeftColor: c.accent }]}>
              <Text style={[styles.where, { color: c.mutedText }]}>{x.where}</Text>
              <EvidenceText text={x.text} style={[page.body, { color: c.text }]} />
            </View>
          ))
        )}
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flex2: { flex: 2 },
  flex3: { flex: 3 },
  bold: { fontWeight: '600' },
  idCol: { width: 150 },
  kindCol: { width: 170 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
  registryHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  search: {
    width: 280,
    maxWidth: '100%',
    height: 36,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontFamily: fonts.body,
    fontSize: 13.5,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as never } : null),
  },
  more: { alignSelf: 'center', paddingVertical: 10 },
  moreText: { fontFamily: fonts.body, fontSize: 13.5, fontWeight: '700' },
  excerpt: { borderLeftWidth: 3, paddingLeft: 12, paddingVertical: 4, gap: 2 },
  where: { fontFamily: fonts.body, fontSize: 11.5, fontWeight: '700' },
});
