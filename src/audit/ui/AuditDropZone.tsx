import React, { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { fonts } from '../../theme/themes';
import { GlassButton } from '../../components/Glass';
import { Icon } from '../../components/Icon';
import { dropSupported, type ReadDrop, useFolderDrop } from './dropFiles';

/**
 * Where the data to audit comes from. On the web: a dashed zone that takes a
 * dropped folder or files, plus a Choose folder button. On iOS/Android: the button.
 */
export function AuditDropZone({
  onChoose,
  onDrop,
  picking,
  disabled,
  hint,
}: {
  onChoose: () => void;
  /** Gets a function that reads the dropped files (web only). */
  onDrop: (read: ReadDrop) => void;
  picking?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const over = useFolderDrop(ref, !disabled && !picking, onDrop);

  const button = (
    <GlassButton
      label={picking ? 'Opening…' : 'Choose folder'}
      onPress={onChoose}
      loading={picking}
      disabled={disabled}
      accessibilityLabel="Choose a folder to audit"
    />
  );

  if (!dropSupported) {
    return (
      <View style={styles.native}>
        {button}
        {hint ? <Text style={[styles.hint, { color: c.mutedText }]}>{hint}</Text> : null}
      </View>
    );
  }

  return (
    <View
      ref={ref}
      style={[
        styles.zone,
        { borderColor: over ? c.primary : c.inputBorder, backgroundColor: over ? c.panel : c.inputBg },
      ]}
    >
      <Icon name="folder" color={c.primary} size={36} />
      <Text style={[styles.title, { color: c.text }]}>{over ? 'Drop to add' : 'Drag a folder or files here'}</Text>
      {hint ? <Text style={[styles.hint, { color: c.mutedText }]}>{hint}</Text> : null}
      <Text style={[styles.or, { color: c.mutedText }]}>or</Text>
      {button}
    </View>
  );
}

const styles = StyleSheet.create({
  zone: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 26,
    paddingHorizontal: 18,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 14,
  },
  native: { gap: 8 },
  title: { fontFamily: fonts.body, fontSize: 15, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  hint: { fontFamily: fonts.body, fontSize: 12.5, textAlign: 'center' },
  or: { fontFamily: fonts.body, fontSize: 12, marginVertical: 2 },
});
