import { LinearGradient } from "expo-linear-gradient";
import { Eye, EyeOff, Lock, Wallet as WalletIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Wallet } from "../api";
import { formatVnd } from "../forms";
import { shortenId } from "../formatters";
import { hapticLight } from "../haptics";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../theme/tokens";
import { CopyButton } from "./primitives";

export function HeroBalanceCard({
  wallet,
  variant = "personal",
  label = "Available balance",
  locked = false,
}: {
  wallet: Wallet;
  variant?: "personal" | "business";
  label?: string;
  locked?: boolean;
}) {
  const [hidden, setHidden] = useState(false);
  const gradientColors: readonly [string, string, string] =
    variant === "business"
      ? [palette.businessDeep, palette.businessMid, "#235C6D"]
      : [palette.brandDeep, "#153D48", palette.brandMid];

  const masked = "•••••• ₫";
  const isLocked = locked || wallet.status === "LOCKED";

  return (
    <LinearGradient
      colors={gradientColors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.card, elevation.hero]}
    >
      <View style={styles.decorativeGlow} pointerEvents="none" />
      <View style={styles.topRow}>
        <View style={styles.labelRow}>
          <WalletIcon size={15} color={palette.brandMint} strokeWidth={2.2} />
          <Text style={styles.topLabel}>{label}</Text>
        </View>
        <View style={styles.topControls}>
          <View
            style={[
              styles.statusPill,
              isLocked ? styles.statusLocked : styles.statusActive,
            ]}
          >
            {isLocked ? (
              <Lock size={11} color="#FFD2D7" strokeWidth={2.5} />
            ) : (
              <View style={styles.activeDot} />
            )}
            <Text
              style={[
                styles.statusText,
                isLocked ? styles.statusTextLocked : styles.statusTextActive,
              ]}
            >
              {isLocked ? "Locked" : "Active"}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? "Show balance" : "Hide balance"}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => {
              hapticLight();
              setHidden((value) => !value);
            }}
            style={({ pressed }) => [styles.eyeBtn, pressed && styles.pressed]}
          >
            {hidden ? (
              <EyeOff size={17} color={palette.onDark} />
            ) : (
              <Eye size={17} color={palette.onDark} />
            )}
          </Pressable>
        </View>
      </View>

      <Text
        selectable={!hidden}
        accessibilityLabel={`${label}: ${hidden ? "hidden" : formatVnd(wallet.availableBalance)}`}
        style={styles.amount}
      >
        {hidden ? masked : formatVnd(wallet.availableBalance)}
      </Text>

      <View style={styles.idRow}>
        <Text selectable style={styles.walletId}>
          ID {shortenId(wallet.id, 8, 4)}
        </Text>
        <CopyButton
          value={wallet.id}
          label="Copy ID"
          toastMessage="Wallet ID copied"
          accessibilityLabel="Copy full wallet ID"
          onDark
        />
      </View>

      {variant === "personal" && (
        <>
          <View style={styles.divider} />
          <View style={styles.breakdown}>
            <View style={styles.metric}>
              <Text style={styles.metricLabel}>Held for withdrawal</Text>
              <Text style={styles.metricValue}>
                {hidden ? masked : formatVnd(wallet.heldBalance)}
              </Text>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metric}>
              <Text style={styles.metricLabel}>Total balance</Text>
              <Text style={styles.metricValue}>
                {hidden ? masked : formatVnd(wallet.totalBalance)}
              </Text>
            </View>
          </View>
        </>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    padding: spacing.xl,
    gap: spacing.md,
    overflow: "hidden",
    position: "relative",
  },
  decorativeGlow: {
    position: "absolute",
    top: -48,
    right: -36,
    width: 164,
    height: 164,
    borderRadius: 999,
    backgroundColor: "rgba(95, 224, 194, 0.12)",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  topLabel: {
    ...typography.captionBold,
    fontSize: 13,
    color: palette.onDarkMuted,
  },
  topControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  statusActive: {
    backgroundColor: "rgba(95, 224, 194, 0.16)",
  },
  statusLocked: {
    backgroundColor: "rgba(180, 35, 54, 0.35)",
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    backgroundColor: palette.brandMint,
  },
  statusText: {
    ...typography.captionBold,
    fontSize: 11,
  },
  statusTextActive: {
    color: palette.brandMint,
  },
  statusTextLocked: {
    color: "#FFD2D7",
  },
  eyeBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: palette.onDarkSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    opacity: 0.72,
  },
  amount: {
    ...typography.displayBalance,
    color: palette.onDark,
  },
  idRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  walletId: {
    ...typography.caption,
    fontSize: 13,
    color: palette.onDarkMuted,
    fontVariant: ["tabular-nums"],
  },
  divider: {
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    marginTop: spacing.xs,
  },
  breakdown: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  metric: {
    flex: 1,
    gap: 2,
  },
  metricDivider: {
    width: 1,
    alignSelf: "stretch",
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  metricLabel: {
    ...typography.caption,
    color: palette.onDarkMuted,
  },
  metricValue: {
    ...typography.label,
    fontSize: 14,
    color: palette.onDark,
    fontVariant: ["tabular-nums"],
  },
});
