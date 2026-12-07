import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  XCircle,
} from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import type { StatusTone } from "../../formatters";
import { palette, radii, typography } from "../../theme/tokens";

export type BadgeIconKind = "check" | "clock" | "alert" | "x" | "lock" | "info";

export function StatusBadge({
  label,
  tone = "neutral",
  icon,
}: {
  label: string;
  tone?: StatusTone;
  icon?: BadgeIconKind;
}) {
  const colors = toneColors[tone];
  const resolvedIcon =
    icon ??
    (tone === "success"
      ? "check"
      : tone === "warning"
        ? "clock"
        : tone === "danger"
          ? "x"
          : tone === "info"
            ? "info"
            : "clock");

  const IconComponent = {
    check: CheckCircle2,
    clock: Clock,
    alert: AlertTriangle,
    x: XCircle,
    lock: Lock,
    info: Info,
  }[resolvedIcon];

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: colors.bg,
          borderColor: colors.border,
        },
      ]}
    >
      <IconComponent size={13} color={colors.fg} strokeWidth={2.25} />
      <Text style={[styles.text, { color: colors.fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  text: {
    ...typography.captionBold,
    fontSize: 12,
  },
});

const toneColors: Record<
  StatusTone,
  { fg: string; bg: string; border: string }
> = {
  success: {
    fg: palette.successFg,
    bg: palette.successBg,
    border: palette.successBorder,
  },
  warning: {
    fg: palette.warningFg,
    bg: palette.warningBg,
    border: palette.warningBorder,
  },
  danger: {
    fg: palette.dangerFg,
    bg: palette.dangerBg,
    border: palette.dangerBorder,
  },
  info: {
    fg: palette.infoFg,
    bg: palette.infoBg,
    border: palette.infoBorder,
  },
  neutral: {
    fg: palette.neutralFg,
    bg: palette.neutralBg,
    border: palette.neutralBorder,
  },
};
