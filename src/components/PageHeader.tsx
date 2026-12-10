import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';

/** Page width on wide screens; content stays centered beyond it. */
export const PAGE_MAX_WIDTH = 1220;
/** Width of form pages (audit setup, settings), so fields stay readable. */
export const FORM_MAX_WIDTH = 820;

/**
 * A page's title row: title and subtitle on the left, action buttons on the
 * right (they wrap underneath on narrow screens). In a theme with the slide
 * deck's touches (Deep Teal), a small uppercase label sits above the title and
 * a title of two or more words ends in an italic word in the accent color.
 */
export function PageHeader({
  title,
  eyebrow,
  subtitle,
  actions,
}: {
  title: string;
  /** Short section label shown above the title, in capitals (signature themes only). */
  eyebrow?: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const split = theme.signature ? /^(.*\s)(\S+)$/.exec(title) : null;
  return (
    <View style={styles.row}>
      <View style={styles.text}>
        {theme.signature && eyebrow ? (
          <Text style={[styles.eyebrow, { color: c.text }]}>{eyebrow.toUpperCase()}</Text>
        ) : null}
        <Text
          style={[styles.title, theme.signature && styles.titleSignature, { color: c.text, letterSpacing: theme.displayTracking }]}
          accessibilityRole="header"
        >
          {split ? (
            <>
              {split[1]}
              <Text style={[styles.italic, { color: c.accent }]}>{split[2]}</Text>
            </>
          ) : (
            title
          )}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: c.mutedText }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    marginBottom: 22,
  },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 280 },
  title: { fontFamily: fonts.display, fontSize: 32, letterSpacing: 1, lineHeight: 38 },
  titleSignature: { fontSize: 38, lineHeight: 46, fontWeight: '400' },
  italic: { fontStyle: 'italic' },
  eyebrow: { fontFamily: fonts.body, fontSize: 13, letterSpacing: 1.6, marginBottom: 8 },
  subtitle: { fontFamily: fonts.body, fontSize: 14, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});
