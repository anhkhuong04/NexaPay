import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import {
  ArrowUpRight,
  ChevronRight,
  Clock,
  Landmark,
  PlusCircle,
  QrCode,
  Wallet as WalletIcon,
} from "lucide-react-native";
import { useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  ActivityGroupList,
  Banner,
  BrandHeader,
  Button,
  CardSkeleton,
  EmptyState,
  HeroBalanceCard,
  HeroSkeleton,
  QuickActionRow,
  Screen,
  SectionHeader,
} from "../../../src/components";
import { hapticLight } from "../../../src/haptics";
import { useSaved, useWallet } from "../../../src/personal";
import { useClient } from "../../../src/runtime";
import { palette, radii, spacing, typography } from "../../../src/theme/tokens";

export default function WalletHome() {
  const client = useClient();
  const balance = useWallet();
  const saved = useSaved();
  const recent = useQuery({
    queryKey: ["recent-activity"],
    queryFn: () => client.readActivity({}),
  });
  const wallet = balance.data;
  const { refetch } = balance;

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  const moneyDisabled = balance.isError || wallet?.status !== "ACTIVE";
  const refreshing =
    (balance.isFetching && !balance.isPending) ||
    (recent.isFetching && !recent.isPending) ||
    (saved.isFetching && !saved.isPending);

  function refreshAll() {
    void balance.refetch();
    void recent.refetch();
    void saved.refetch();
  }

  return (
    <Screen tab refreshing={refreshing} onRefresh={refreshAll}>
      <BrandHeader />

      {balance.isPending ? (
        <HeroSkeleton />
      ) : balance.isError ? (
        <Banner
          tone="error"
          title="Could not load wallet"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              pending={balance.isFetching}
              onPress={() => void balance.refetch()}
            />
          }
        >
          Unable to read your VND balance right now.
        </Banner>
      ) : (
        wallet && <HeroBalanceCard wallet={wallet} />
      )}

      {wallet?.status === "LOCKED" && (
        <Banner tone="warning" title="Wallet locked">
          New transfers and top-ups are disabled. You can still view history and
          check saved commands.
        </Banner>
      )}

      <QuickActionRow
        items={[
          {
            id: "scan",
            label: "Scan QR",
            highlight: true,
            icon: (
              <QrCode size={22} color={palette.brandMint} strokeWidth={2.2} />
            ),
            onPress: () => router.push("/scan"),
          },
          {
            id: "send",
            label: "Send",
            disabled: moneyDisabled,
            icon: (
              <ArrowUpRight
                size={22}
                color={palette.brandDeep}
                strokeWidth={2.2}
              />
            ),
            onPress: () => router.push("/send"),
          },
          {
            id: "bank",
            label: "Banking",
            icon: (
              <Landmark size={22} color={palette.brandDeep} strokeWidth={2.1} />
            ),
            onPress: () => router.push("/bank"),
          },
          {
            id: "fund",
            label: "Top up",
            disabled: moneyDisabled,
            icon: (
              <PlusCircle
                size={22}
                color={palette.brandMintDark}
                strokeWidth={2.2}
              />
            ),
            onPress: () => router.push("/fund"),
          },
        ]}
      />

      {!!saved.data?.length && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Saved Commands, ${saved.data.length} to check`}
          onPress={() => {
            hapticLight();
            router.push("/saved");
          }}
          style={({ pressed }) => [
            styles.savedBanner,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.savedIcon}>
            <Clock size={18} color={palette.warningFg} strokeWidth={2.2} />
          </View>
          <View style={styles.savedContent}>
            <Text style={styles.savedTitle}>
              {saved.data.length === 1
                ? "1 command needs a status check"
                : `${saved.data.length} commands need a status check`}
            </Text>
            <Text style={styles.savedSub}>
              Tap to look up the server outcome before retrying.
            </Text>
          </View>
          <ChevronRight size={18} color={palette.warningFg} />
        </Pressable>
      )}

      <View style={styles.activitySection}>
        <SectionHeader
          title="Recent activity"
          action={
            recent.data && recent.data.items.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                onPress={() => {
                  hapticLight();
                  router.navigate("/history");
                }}
                style={({ pressed }) => [
                  styles.seeAllBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.seeAllText}>See all</Text>
                <ChevronRight size={16} color={palette.brandMid} />
              </Pressable>
            ) : undefined
          }
        />

        {recent.isPending && <CardSkeleton rows={3} />}

        {recent.isError && (
          <Banner
            tone="error"
            action={
              <Button
                size="sm"
                variant="secondary"
                label="Retry activity"
                onPress={() => void recent.refetch()}
              />
            }
          >
            Could not load recent activity.
          </Banner>
        )}

        {!recent.isError && recent.data?.items.length === 0 && (
          <EmptyState
            icon={<WalletIcon size={24} color={palette.brandMid} />}
            title="No activity yet"
            description="Add funds to your wallet to send money, transfer to bank, or pay by QR."
            actionLabel={moneyDisabled ? undefined : "Add funds"}
            onAction={moneyDisabled ? undefined : () => router.push("/fund")}
          />
        )}

        {recent.data && recent.data.items.length > 0 && (
          <ActivityGroupList
            items={recent.data.items.slice(0, 4)}
            grouped={false}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  savedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: palette.warningBg,
    borderWidth: 1,
    borderColor: palette.warningBorder,
    borderRadius: radii.lg,
    padding: spacing.md + 2,
  },
  savedIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: "rgba(154, 91, 0, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  savedContent: {
    flex: 1,
    gap: 2,
  },
  savedTitle: {
    ...typography.label,
    fontSize: 14,
    color: palette.warningFg,
  },
  savedSub: {
    ...typography.caption,
    color: palette.inkPrimary,
  },
  activitySection: {
    gap: spacing.md,
  },
  seeAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
  },
  seeAllText: {
    ...typography.label,
    fontSize: 13,
    color: palette.brandMid,
  },
  pressed: {
    opacity: 0.78,
  },
});
