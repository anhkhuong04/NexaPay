import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { ArrowDownLeft, ArrowUpRight, Landmark } from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { bankName, bankStatus } from "../../src/bank-contract";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  Divider,
  EmptyState,
  Screen,
  SectionHeader,
  StatusBadge,
} from "../../src/components";
import { formatVnd } from "../../src/forms";
import {
  bankDisplayName,
  dateLabel,
  statusBadgeInfo,
} from "../../src/formatters";
import { hapticLight } from "../../src/haptics";
import { describe, useWallet } from "../../src/personal";
import { useClient } from "../../src/runtime";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../../src/theme/tokens";

export default function Bank() {
  const client = useClient();
  const wallet = useWallet();
  const focused = useIsFocused();
  const history = useInfiniteQuery({
    queryKey: ["bank-operations"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => client.readBankList(pageParam),
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: focused ? 5000 : false,
  });

  const operations = history.data?.pages.flatMap((page) => page.items) ?? [];
  const active = wallet.data?.status === "ACTIVE";
  const refreshing =
    (history.isFetching && !history.isPending && !history.isFetchingNextPage) ||
    (wallet.isFetching && !wallet.isPending);

  return (
    <Screen
      stack
      refreshing={refreshing}
      onRefresh={() => {
        void wallet.refetch();
        void history.refetch();
      }}
    >
      {wallet.isError && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Retry wallet"
              onPress={() => void wallet.refetch()}
            />
          }
        >
          {describe(wallet.error)}
        </Banner>
      )}

      {wallet.data?.status === "LOCKED" && (
        <Banner tone="warning" title="Wallet locked">
          New deposits and withdrawals are disabled. You can still check ongoing
          bank operations.
        </Banner>
      )}

      <View style={styles.tileRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bank deposit"
          accessibilityState={{ disabled: !active }}
          disabled={!active}
          onPress={() => {
            hapticLight();
            router.push({
              pathname: "/bank-submit",
              params: { type: "MOCK_DEPOSIT" },
            });
          }}
          style={({ pressed }) => [
            styles.tile,
            elevation.card,
            !active && styles.tileDisabled,
            pressed && active && styles.pressed,
          ]}
        >
          <View
            style={[styles.tileIcon, { backgroundColor: palette.successBg }]}
          >
            <ArrowDownLeft size={20} color={palette.successFg} />
          </View>
          <Text style={styles.tileTitle}>Deposit</Text>
          <Text style={styles.tileSub}>Add from linked bank</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bank withdrawal"
          accessibilityState={{ disabled: !active }}
          disabled={!active}
          onPress={() => {
            hapticLight();
            router.push({
              pathname: "/bank-submit",
              params: { type: "MOCK_WITHDRAWAL" },
            });
          }}
          style={({ pressed }) => [
            styles.tile,
            elevation.card,
            !active && styles.tileDisabled,
            pressed && active && styles.pressed,
          ]}
        >
          <View
            style={[styles.tileIcon, { backgroundColor: palette.brandSoft }]}
          >
            <ArrowUpRight size={20} color={palette.brandDeep} />
          </View>
          <Text style={styles.tileTitle}>Withdraw</Text>
          <Text style={styles.tileSub}>Hold & send to bank</Text>
        </Pressable>
      </View>

      <View style={styles.listSection}>
        <SectionHeader title="Bank operations" />

        {history.isPending && <CardSkeleton rows={3} />}

        {history.isError && (
          <Banner
            tone="error"
            action={
              <Button
                size="sm"
                variant="secondary"
                label="Reload operations"
                onPress={() => void history.refetch()}
              />
            }
          >
            {describe(history.error)}
          </Banner>
        )}

        {history.isSuccess && !operations.length && (
          <EmptyState
            icon={<Landmark size={24} color={palette.brandMid} />}
            title="No bank operations yet"
            description="Deposit or withdraw VND to track processing holds and bank transfers."
          />
        )}

        {operations.length > 0 && (
          <Card tone="flush">
            {operations.map((operation, index) => {
              const badge = statusBadgeInfo(operation.status);
              const isWithdraw = operation.operationType === "MOCK_WITHDRAWAL";
              return (
                <Fragment key={operation.operationId}>
                  {index > 0 && <Divider />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${bankName[operation.operationType]}, ${formatVnd(operation.amount)}, ${bankStatus[operation.status]}`}
                    onPress={() => {
                      hapticLight();
                      router.push({
                        pathname: "/bank-operation",
                        params: { id: operation.operationId },
                      });
                    }}
                    style={({ pressed }) => [
                      styles.opRow,
                      pressed && styles.opPressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.opIcon,
                        {
                          backgroundColor: isWithdraw
                            ? palette.brandSoft
                            : palette.successBg,
                        },
                      ]}
                    >
                      {isWithdraw ? (
                        <ArrowUpRight size={18} color={palette.brandDeep} />
                      ) : (
                        <ArrowDownLeft size={18} color={palette.successFg} />
                      )}
                    </View>
                    <View style={styles.opMiddle}>
                      <Text style={styles.opTitle}>
                        {bankName[operation.operationType]}
                      </Text>
                      <Text style={styles.opSub}>
                        {bankDisplayName(operation.bankName)} ·{" "}
                        {dateLabel(operation.updatedAt)}
                      </Text>
                    </View>
                    <View style={styles.opRight}>
                      <Text style={styles.opAmount}>
                        {formatVnd(operation.amount)}
                      </Text>
                      <StatusBadge
                        label={bankStatus[operation.status]}
                        tone={badge.tone}
                      />
                    </View>
                  </Pressable>
                </Fragment>
              );
            })}
          </Card>
        )}

        {history.hasNextPage && (
          <Button
            variant="secondary"
            label="Load more bank operations"
            pending={history.isFetchingNextPage}
            onPress={() => void history.fetchNextPage()}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tileRow: {
    flexDirection: "row",
    gap: spacing.md,
  },
  tile: {
    flex: 1,
    backgroundColor: palette.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    padding: spacing.lg,
    gap: spacing.xs + 2,
    minHeight: 112,
  },
  tileDisabled: {
    opacity: 0.48,
  },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  tileTitle: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
  },
  tileSub: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.985 }],
  },
  listSection: {
    gap: spacing.md,
  },
  opRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    backgroundColor: palette.card,
  },
  opPressed: {
    backgroundColor: palette.subtle,
  },
  opIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  opMiddle: {
    flex: 1,
    gap: 2,
  },
  opTitle: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
  },
  opSub: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  opRight: {
    alignItems: "flex-end",
    gap: 4,
  },
  opAmount: {
    ...typography.rowTitle,
    color: palette.brandDeep,
    fontVariant: ["tabular-nums"],
  },
});
