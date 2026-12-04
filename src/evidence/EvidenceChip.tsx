import React from 'react';
import { Platform, Pressable, StyleSheet, Text, type TextStyle, type StyleProp } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { tint } from '../components/ui/Badge';
import { EVIDENCE_ID, useEvidence } from './EvidenceContext';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, Consolas, monospace' });

/** A clickable evidence ID that opens the evidence pop-up. */
export function EvidenceChip({ id }: { id: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { open } = useEvidence();
  return (
    <Pressable
      onPress={() => open(id)}
      accessibilityRole="button"
      accessibilityLabel={`Evidence ${id}`}
      style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
        styles.chip,
        {
          backgroundColor: hovered || pressed ? c.buttonBg : tint(c.accent, theme.dark ? 0.2 : 0.1),
          borderColor: c.glassBorder,
        },
      ]}
    >
      {({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => (
        <Text style={[styles.text, { color: hovered || pressed ? c.buttonText : c.accent }]}>{id}</Text>
      )}
    </Pressable>
  );
}

/**
 * Text in which every evidence ID (E-… or F3:R12) is a tappable chip, for
 * report text and chat replies. Pass the usual Text style.
 */
export function EvidenceText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { open } = useEvidence();
  const parts: { text: string; id?: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(EVIDENCE_ID)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ text: m[0], id: true });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });

  return (
    <Text style={style}>
      {parts.map((p, i) =>
        p.id ? (
          <Text
            key={i}
            onPress={() => open(p.text)}
            accessibilityRole="button"
            accessibilityLabel={`Evidence ${p.text}`}
            style={[styles.inline, { color: c.accent, backgroundColor: tint(c.accent, theme.dark ? 0.2 : 0.1) }]}
          >
            {p.text}
          </Text>
        ) : (
          <React.Fragment key={i}>{p.text}</React.Fragment>
        ),
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 6, paddingVertical: 2, paddingHorizontal: 7 },
  text: { fontFamily: MONO, fontSize: 11.5, fontWeight: '700' },
  inline: { fontFamily: MONO, fontSize: 12, fontWeight: '700', borderRadius: 4, paddingHorizontal: 3 },
});
