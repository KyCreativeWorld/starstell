/** The Report tab's "Switch report" pop-up: recent reports, plus uploading a report file. */
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassButton } from './Glass';
import { RecentReportList } from './HeaderControls';

export function ReportPicker({
  open,
  onClose,
  onUpload,
}: {
  open: boolean;
  onClose: () => void;
  /** Opens the file picker for a PDF or Markdown report. */
  onUpload: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.center}>
        <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} accessibilityLabel="Close" />
        <View
          accessibilityViewIsModal
          style={[styles.box, { backgroundColor: c.menu, borderColor: c.glassBorder, shadowColor: c.shadow }]}
        >
          <View style={styles.head}>
            <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
              Switch report
            </Text>
            <GlassButton label="Close" size="sm" variant="ghost" onPress={onClose} />
          </View>
          <Text style={[styles.section, { color: c.mutedText }]}>Recent reports</Text>
          <RecentReportList onDone={onClose} maxHeight={320} />
          <View style={[styles.rule, { backgroundColor: c.inputBorder }]} />
          <Text style={[styles.section, { color: c.mutedText }]}>Older report</Text>
          <Text style={[styles.body, { color: c.text }]}>
            Upload a report file: a consulting report PDF, or a PDF or Markdown file downloaded from Starstell.
          </Text>
          <GlassButton
            label="Upload report file"
            onPress={() => {
              onClose();
              onUpload();
            }}
            style={styles.upload}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.35)' },
  box: {
    width: '100%',
    maxWidth: 460,
    borderWidth: 1,
    borderRadius: 14,
    padding: 18,
    gap: 6,
    elevation: 12,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 28,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  title: { fontFamily: fonts.display, fontSize: 24 },
  section: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 4 },
  body: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19 },
  rule: { height: 1, marginVertical: 10 },
  upload: { alignSelf: 'flex-start', marginTop: 8 },
});
