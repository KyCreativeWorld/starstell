import React from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { Icon } from '../components/Icon';
import { Badge } from '../components/ui/Badge';
import type { EvidenceRecord } from './EvidenceContext';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, Consolas, monospace' });

/** Centered pop-up showing one evidence record: its source, file and content. */
export function EvidenceModal({ id, record, onClose }: { id: string | null; record: EvidenceRecord | null; onClose: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { height } = useWindowDimensions();

  return (
    <Modal visible={!!id} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.center}>
        <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} accessibilityLabel="Close evidence" />
        <View
          accessibilityViewIsModal
          style={[styles.box, { maxHeight: height * 0.82, backgroundColor: c.menu, borderColor: c.glassBorder, shadowColor: c.shadow }]}
        >
          <View style={styles.head}>
            <View style={styles.flex}>
              <Text style={[styles.id, { color: c.accent }]}>{id}</Text>
              <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
                {record?.title ?? 'Evidence not available'}
              </Text>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} style={styles.close}>
              <Icon name="close" size={18} color={c.mutedText} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {!record ? (
              <Text style={[styles.text, { color: c.mutedText }]}>
                Not available. This record isn’t in the loaded report, and the audit files it came from aren’t open in this
                session. Run the audit again to see its records.
              </Text>
            ) : (
              <>
                <View style={styles.meta}>
                  <Badge label={record.source} tone="teal" />
                  {record.refCount !== undefined ? (
                    <Badge label={`${record.refCount} source event${record.refCount === 1 ? '' : 's'}`} tone="muted" />
                  ) : null}
                </View>
                {record.file ? (
                  <Text style={[styles.small, { color: c.mutedText }]}>
                    File: <Text style={{ color: c.text }}>{record.file}</Text>
                  </Text>
                ) : null}

                {record.fields.length ? (
                  <View style={[styles.table, { borderColor: c.glassBorder }]}>
                    {record.fields.map((f, i) => (
                      <View key={`${f.label}-${i}`} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: c.glassBorder }]}>
                        <Text style={[styles.label, { color: c.mutedText }]}>{f.label}</Text>
                        <Text selectable style={[styles.value, { color: c.text }]}>
                          {f.value}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {record.content ? (
                  <Text selectable style={[styles.code, { color: c.text, backgroundColor: c.inputBg, borderColor: c.inputBorder }]}>
                    {record.content}
                  </Text>
                ) : null}

                {record.refs?.length ? (
                  <>
                    <Text style={[styles.section, { color: c.mutedText }]}>
                      Linked source events
                      {record.refCount && record.refCount > record.refs.length ? ` (first ${record.refs.length} of ${record.refCount})` : ''}
                    </Text>
                    <Text selectable style={[styles.code, { color: c.text, backgroundColor: c.inputBg, borderColor: c.inputBorder }]}>
                      {record.refs.join('\n')}
                    </Text>
                  </>
                ) : record.source === 'Starstell engine' ? (
                  <Text style={[styles.small, { color: c.mutedText }]}>
                    A summary or simulation record, with no individual source events.
                  </Text>
                ) : null}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.35)' },
  box: {
    width: '100%',
    maxWidth: 560,
    borderWidth: 1,
    borderRadius: 14,
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.25,
    shadowRadius: 32,
    elevation: 16,
    overflow: 'hidden',
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  close: { padding: 4 },
  id: { fontFamily: MONO, fontSize: 12, fontWeight: '700', marginBottom: 4 },
  title: { fontFamily: fonts.body, fontSize: 17, fontWeight: '700' },
  body: { paddingHorizontal: 20, paddingBottom: 20, gap: 12 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  text: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  small: { fontFamily: fonts.body, fontSize: 12.5 },
  table: { borderWidth: 1, borderRadius: 8 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 7, paddingHorizontal: 10 },
  label: { fontFamily: fonts.body, fontSize: 12.5, fontWeight: '600', width: '38%', textTransform: 'capitalize' },
  value: { fontFamily: MONO, fontSize: 12.5, flex: 1 },
  section: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  code: { fontFamily: MONO, fontSize: 12, lineHeight: 17, borderWidth: 1, borderRadius: 8, padding: 10 },
});
