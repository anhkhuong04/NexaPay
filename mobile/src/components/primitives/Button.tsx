import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { hapticLight } from "../../haptics";
import { palette, radii, spacing, typography } from "../../theme/tokens";

export type ButtonVariant =
  "primary" | "secondary" | "ghost" | "danger" | "dangerOutline" | "mint";

export type ButtonSize = "md" | "sm";

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  disabled = false,
  pending = false,
  icon,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  pending?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const isDisabled = disabled || pending;
  const spinnerColor =
    variant === "primary" || variant === "danger"
      ? palette.onDark
      : variant === "dangerOutline"
        ? palette.dangerFg
        : palette.brandDeep;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: pending }}
      disabled={isDisabled}
      hitSlop={
        size === "sm" ? { top: 6, bottom: 6, left: 6, right: 6 } : undefined
      }
      onPress={() => {
        hapticLight();
        onPress();
      }}
      style={({ pressed }) => [
        styles.base,
        size === "sm" ? styles.sm : styles.md,
        variantStyles[variant],
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {pending ? <ActivityIndicator size="small" color={spinnerColor} /> : icon}
      <Text
        style={[
          size === "sm" ? styles.textSm : styles.textMd,
          variantTextStyles[variant],
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderRadius: radii.md,
  },
  md: {
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  sm: {
    minHeight: 42,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.sm,
  },
  textMd: {
    ...typography.label,
    fontSize: 15,
    textAlign: "center",
    flexShrink: 1,
  },
  textSm: {
    ...typography.captionBold,
    fontSize: 13,
    textAlign: "center",
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  disabled: {
    opacity: 0.48,
  },
});

const variantStyles = StyleSheet.create({
  primary: {
    backgroundColor: palette.brandDeep,
  },
  secondary: {
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderStrong,
  },
  ghost: {
    backgroundColor: "transparent",
  },
  danger: {
    backgroundColor: palette.dangerFg,
  },
  dangerOutline: {
    backgroundColor: palette.dangerBg,
    borderWidth: 1,
    borderColor: palette.dangerBorder,
  },
  mint: {
    backgroundColor: palette.brandMint,
  },
});

const variantTextStyles = StyleSheet.create({
  primary: {
    color: palette.onDark,
  },
  secondary: {
    color: palette.brandDeep,
  },
  ghost: {
    color: palette.brandMid,
  },
  danger: {
    color: palette.onDark,
  },
  dangerOutline: {
    color: palette.dangerFg,
  },
  mint: {
    color: palette.brandDeep,
  },
});
