import type { PropsWithChildren, ReactNode } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";

export type CardTone =
  "default" | "subtle" | "tinted" | "warning" | "danger" | "flush";

export function Card({
  children,
  tone = "default",
  style,
}: PropsWithChildren<{
  tone?: CardTone;
  style?: StyleProp<ViewStyle>;
}>) {
  return (
    <View
      style={[
        styles.base,
        toneStyles[tone],
        tone === "default" && elevation.card,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {action}
    </View>
  );
}

export function KeyValueRow({
  label,
  value,
  valueTone = "default",
  selectable = false,
  trailing,
}: {
  label: string;
  value: string;
  valueTone?: "default" | "strong" | "success" | "muted";
  selectable?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <View style={styles.kvRight}>
        <Text
          selectable={selectable}
          style={[
            styles.kvValue,
            valueTone === "strong" && styles.kvValueStrong,
            valueTone === "success" && styles.kvValueSuccess,
            valueTone === "muted" && styles.kvValueMuted,
          ]}
        >
          {value}
        </Text>
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
  },
  divider: {
    height: 1,
    backgroundColor: palette.borderSubtle,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
    flexShrink: 1,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  kvLabel: {
    ...typography.body,
    fontSize: 14,
    color: palette.inkSecondary,
    flexShrink: 0,
  },
  kvRight: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.xs,
    flexWrap: "wrap",
  },
  kvValue: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: palette.inkPrimary,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
  },
  kvValueStrong: {
    fontFamily: typography.label.fontFamily,
    fontSize: 15,
    color: palette.brandDeep,
  },
  kvValueSuccess: {
    fontFamily: typography.label.fontFamily,
    color: palette.successFg,
  },
  kvValueMuted: {
    color: palette.inkSecondary,
  },
});

const toneStyles = StyleSheet.create({
  default: {
    backgroundColor: palette.card,
    borderColor: palette.borderSubtle,
  },
  flush: {
    backgroundColor: palette.card,
    borderColor: palette.borderSubtle,
    padding: 0,
    gap: 0,
    overflow: "hidden",
  },
  subtle: {
    backgroundColor: palette.subtle,
    borderColor: palette.borderSubtle,
  },
  tinted: {
    backgroundColor: palette.brandMintSoft,
    borderColor: palette.successBorder,
  },
  warning: {
    backgroundColor: palette.warningBg,
    borderColor: palette.warningBorder,
  },
  danger: {
    backgroundColor: palette.dangerBg,
    borderColor: palette.dangerBorder,
  },
});
