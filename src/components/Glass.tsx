import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts, frosted } from '../theme/themes';

/** Glassy, slightly transparent window. */
export function GlassCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.card,
        frosted,
        {
          borderRadius: theme.radius.card,
          backgroundColor: theme.colors.glass,
          borderColor: theme.colors.glassBorder,
          borderTopColor: theme.colors.glassHighlight,
          shadowColor: theme.colors.shadow,
          backgroundImage: theme.colors.glassSheen,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

type ButtonVariant = 'primary' | 'ghost';

/**
 * Flat button, the same in every theme: solid (primary) or outlined (ghost),
 * in a regular or a small size (for title-row actions). The name is kept from
 * the earlier glass buttons so every screen picks up the new style.
 */
export function GlassButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled,
  loading,
  style,
  accessibilityLabel,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const isPrimary = variant === 'primary';
  const textColor = isPrimary ? c.buttonText : c.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.button,
        size === 'sm' && styles.buttonSm,
        {
          borderRadius: size === 'sm' ? Math.min(theme.radius.button, 8) : theme.radius.button,
          backgroundColor: isPrimary ? c.buttonBg : hovered || pressed ? c.inputBg : 'transparent',
          borderColor: isPrimary ? c.buttonBg : c.inputBorder,
          opacity: disabled ? 0.45 : isPrimary && (hovered || pressed) ? 0.92 : 1,
          transform: [{ translateY: pressed ? 1 : 0 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : (
        <Text style={[styles.buttonText, size === 'sm' && styles.buttonTextSm, { color: textColor }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 20,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 2,
  },
  button: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
  },
  buttonSm: { borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12, minHeight: 32 },
  buttonText: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  buttonTextSm: { fontSize: 12.5 },
});
