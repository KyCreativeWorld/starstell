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
 * right (they wrap underneath on narrow screens).
 */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.row}>
      <View style={styles.text}>
        <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
          {title}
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
  subtitle: { fontFamily: fonts.body, fontSize: 14, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});
