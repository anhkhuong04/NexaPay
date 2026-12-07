import type { ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { palette, radii, spacing, typography } from "../theme/tokens";

const LOGO_HORIZONTAL = require("../../assets/nexpay-logo.png");
const LOGO_ICON = require("../../assets/nexpay-icon.png");

export function BrandLogo({
  variant = "horizontal",
  size = "md",
}: {
  variant?: "horizontal" | "icon";
  size?: "sm" | "md" | "lg";
}) {
  if (variant === "icon") {
    const dim = size === "lg" ? 68 : size === "sm" ? 36 : 52;
    return (
      <Image
        source={LOGO_ICON}
        accessibilityLabel="NexPay logo"
        resizeMode="contain"
        style={{ width: dim, height: dim, borderRadius: radii.md }}
      />
    );
  }
  const dimensions =
    size === "sm"
      ? { width: 108, height: 34 }
      : size === "lg"
        ? { width: 152, height: 48 }
        : { width: 126, height: 40 };

  return (
    <Image
      source={LOGO_HORIZONTAL}
      accessibilityLabel="NexPay"
      resizeMode="contain"
      style={dimensions}
    />
  );
}

export function BrandHeader({
  title,
  subtitle,
  rightSlot,
}: {
  title?: string;
  subtitle?: string;
  rightSlot?: ReactNode;
}) {
  return (
    <View style={styles.wrapper}>
      <View style={styles.topRow}>
        <BrandLogo size="sm" />
        {rightSlot ? <View style={styles.right}>{rightSlot}</View> : null}
      </View>
      {!!title && (
        <View style={styles.titleBlock}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.md,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    minHeight: 40,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  titleBlock: {
    gap: 2,
  },
  title: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
  },
  subtitle: {
    ...typography.body,
    fontSize: 14,
    color: palette.inkSecondary,
  },
});
