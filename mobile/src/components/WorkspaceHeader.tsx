import { router } from "expo-router";
import { ArrowLeftRight, Store } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useBusiness } from "../business";
import { hapticLight } from "../haptics";
import { palette, radii, spacing, typography } from "../theme/tokens";

export function WorkspaceHeader({
  title,
  subtitle,
  showSwitch = true,
}: {
  title: string;
  subtitle?: string;
  showSwitch?: boolean;
}) {
  const merchant = useBusiness();
  return (
    <View style={styles.wrapper}>
      <View style={styles.bar}>
        <View style={styles.pill}>
          <Store size={14} color={palette.brandMint} strokeWidth={2.2} />
          <Text numberOfLines={1} style={styles.pillText}>
            Business · {merchant.displayName}
          </Text>
        </View>
        {showSwitch && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Switch to Personal workspace"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => {
              hapticLight();
              router.replace("/wallet");
            }}
            style={({ pressed }) => [
              styles.switchBtn,
              pressed && styles.pressed,
            ]}
          >
            <ArrowLeftRight size={14} color={palette.brandDeep} />
            <Text style={styles.switchText}>Personal</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.titleBlock}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.md,
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  pill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: palette.businessDeep,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.pill,
  },
  pillText: {
    ...typography.captionBold,
    fontSize: 12,
    color: palette.onDark,
    flexShrink: 1,
  },
  switchBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.pill,
    minHeight: 36,
  },
  switchText: {
    ...typography.captionBold,
    fontSize: 12,
    color: palette.brandDeep,
  },
  pressed: {
    opacity: 0.78,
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
