/**
 * Top-bar controls: the switcher between recently loaded reports, and the
 * badge showing which AI model is set up.
 */
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts, SQUARE } from '../theme/themes';
import { useReport } from '../report/ReportContext';
import { reportId } from '../report/reportStore';
import { useAiConfig } from '../settings/AiConfigContext';
import { detectProvider } from '../aiProvider';
import { useToast } from './Toast';

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** A pill showing the loaded report; opens a list of recent reports to switch to. */
export function ReportSwitcher({ menuTop, menuRight }: { menuTop: number; menuRight: number }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report, history } = useReport();
  const [open, setOpen] = useState(false);
  const currentId = report ? reportId(report) : null;
  const label = report ? history.find((e) => e.id === currentId)?.label ?? 'Loaded report' : 'No report loaded';

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Loaded report: ${label}. Switch report`}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.pill,
          theme.signature && SQUARE,
          styles.switcher,
          { borderColor: c.inputBorder, backgroundColor: pressed || hovered ? c.inputBg : 'transparent' },
        ]}
      >
        <Text numberOfLines={1} style={[styles.pillText, styles.switcherText, { color: report ? c.text : c.mutedText }]}>
          {label}
        </Text>
        <Text style={[styles.caret, { color: c.mutedText }]}>▾</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close menu" />
        <View
          style={[
            styles.menu,
            { top: menuTop, right: menuRight, backgroundColor: c.menu, borderColor: c.glassBorder, shadowColor: c.shadow },
          ]}
        >
          <Text style={[styles.menuHead, { color: c.mutedText }]}>Recent reports</Text>
          <RecentReportList onDone={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

/**
 * Recently loaded reports, newest first; tapping one makes it the current
 * report. Used by the top-bar switcher and the Report tab.
 */
export function RecentReportList({ onDone, maxHeight = 360 }: { onDone?: () => void; maxHeight?: number }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const toast = useToast();
  const { report, history, switchReport } = useReport();
  const currentId = report ? reportId(report) : null;
  if (!history.length) {
    return (
      <Text style={[styles.empty, { color: c.mutedText }]}>
        No reports yet. Upload one on the Report tab or run an audit.
      </Text>
    );
  }
  return (
    <ScrollView style={{ maxHeight }}>
      {history.map((e) => {
        const current = e.id === currentId;
        return (
          <Pressable
            key={e.id}
            onPress={async () => {
              onDone?.();
              if (!current) {
                await switchReport(e.id);
                toast(`Loaded ${e.label}`);
              }
            }}
            accessibilityRole="menuitem"
            accessibilityState={{ selected: current }}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.item,
              { backgroundColor: current || pressed || hovered ? c.inputBg : 'transparent' },
            ]}
          >
            <View style={styles.flex}>
              <Text numberOfLines={1} style={[styles.itemLabel, { color: c.text, fontWeight: current ? '700' : '600' }]}>
                {e.label}
              </Text>
              <Text numberOfLines={1} style={[styles.itemDetail, { color: c.mutedText }]}>
                {e.report.bottlenecks.length} bottlenecks · loaded {shortDate(e.loadedAt)}
              </Text>
            </View>
            {current ? <Text style={[styles.itemDetail, { color: c.primary }]}>Current</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A pill with a status dot and the AI model in use; tapping it opens Settings. */
export function ModelBadge({ onPress }: { onPress: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { savedAi } = useAiConfig();
  const provider = detectProvider(savedAi.apiKey);
  const model = savedAi.model.trim() || provider?.defaultModel;
  const ready = !!provider && !!model;
  const label = ready ? model! : provider ? `${provider.label}: no model` : 'No AI key';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={ready ? `AI model: ${model} (${provider!.label}). Open settings` : `${label}. Open settings`}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.pill,
        theme.signature && SQUARE,
        { borderColor: c.inputBorder, backgroundColor: pressed || hovered ? c.inputBg : 'transparent' },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: ready ? c.success : c.mutedText }]} />
      <Text numberOfLines={1} style={[styles.pillText, styles.badgeText, { color: ready ? c.text : c.mutedText }]}>
        {label}
      </Text>
    </Pressable>
  );
}


const styles = StyleSheet.create({
  flex: { flex: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 99,
    borderWidth: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  pillText: { fontFamily: fonts.body, fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  switcher: { maxWidth: 220 },
  switcherText: { maxWidth: 180 },
  badgeText: { maxWidth: 150 },
  caret: { fontSize: 11 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  menu: {
    position: 'absolute',
    width: 300,
    borderWidth: 1,
    borderRadius: 10,
    padding: 6,
    elevation: 12,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
  },
  menuHead: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', padding: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 6, paddingVertical: 8, paddingHorizontal: 10 },
  itemLabel: { fontFamily: fonts.body, fontSize: 14 },
  itemDetail: { fontFamily: fonts.body, fontSize: 12 },
  empty: { fontFamily: fonts.body, fontSize: 13, padding: 10 },
});
