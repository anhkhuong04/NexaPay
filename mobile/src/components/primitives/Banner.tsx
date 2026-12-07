import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from "lucide-react-native";
import type { PropsWithChildren, ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { palette, radii, spacing, typography } from "../../theme/tokens";

export type BannerTone = "info" | "warning" | "error" | "success";

export function Banner({
  children,
  title,
  tone = "info",
  action,
}: PropsWithChildren<{
  title?: string;
  tone?: BannerTone;
  action?: ReactNode;
}>) {
  const scheme = bannerThemes[tone];
  const Icon = scheme.icon;

  return (
    <View
      accessibilityLiveRegion={tone === "error" ? "assertive" : "polite"}
      style={[
        styles.container,
        {
          backgroundColor: scheme.bg,
          borderColor: scheme.border,
        },
      ]}
    >
      <View style={styles.iconWrap}>
        <Icon size={18} color={scheme.fg} strokeWidth={2.1} />
      </View>
      <View style={styles.content}>
        {!!title && (
          <Text style={[styles.title, { color: scheme.fg }]}>{title}</Text>
        )}
        <Text style={[styles.body, { color: scheme.text }]}>{children}</Text>
        {action && <View style={styles.action}>{action}</View>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.md + 2,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  iconWrap: {
    paddingTop: 2,
  },
  content: {
    flex: 1,
    gap: 4,
  },
  title: {
    ...typography.label,
    fontSize: 14,
  },
  body: {
    ...typography.body,
    fontSize: 14,
    lineHeight: 20,
  },
  action: {
    marginTop: spacing.xs,
    alignSelf: "flex-start",
  },
});

const bannerThemes: Record<
  BannerTone,
  { fg: string; text: string; bg: string; border: string; icon: typeof Info }
> = {
  info: {
    fg: palette.infoFg,
    text: palette.inkPrimary,
    bg: palette.infoBg,
    border: palette.infoBorder,
    icon: Info,
  },
  warning: {
    fg: palette.warningFg,
    text: palette.inkPrimary,
    bg: palette.warningBg,
    border: palette.warningBorder,
    icon: AlertTriangle,
  },
  error: {
    fg: palette.dangerFg,
    text: palette.dangerFg,
    bg: palette.dangerBg,
    border: palette.dangerBorder,
    icon: AlertCircle,
  },
  success: {
    fg: palette.successFg,
    text: palette.inkPrimary,
    bg: palette.successBg,
    border: palette.successBorder,
    icon: CheckCircle2,
  },
};
