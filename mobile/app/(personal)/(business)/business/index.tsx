import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { ChevronRight, Clock, Plus, QrCode } from "lucide-react-native";
import { Fragment, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  BusinessHeading,
  useBusiness,
  useBusinessSaved,
} from "../../../../src/business";
import {
  requestStatus,
  type PaymentRequest,
} from "../../../../src/business-contract";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  Divider,
  EmptyState,
  FilterChips,
  HeroBalanceCard,
  HeroSkeleton,
  Screen,
  SectionHeader,
  StatusBadge,
} from "../../../../src/components";
import { formatVnd } from "../../../../src/forms";
import { dateLabel, statusBadgeInfo } from "../../../../src/formatters";
import { hapticLight } from "../../../../src/haptics";
import { describe } from "../../../../src/personal";
import { useClient } from "../../../../src/runtime";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../../../../src/theme/tokens";

const statusFilters = [
  ["", "All"],
  ["PENDING", "Pending"],
  ["PAID", "Paid"],
  ["EXPIRED", "Expired"],
  ["CANCELLED", "Cancelled"],
] as const;

type StatusFilter = "" | PaymentRequest["status"];

export default function BusinessHome() {
  const client = useClient();
  const merchant = useBusiness();
  const focused = useIsFocused();
  const saved = useBusinessSaved();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");

  const wallet = useQuery({
    queryKey: ["business", merchant.id, "wallet"],
    queryFn: () => client.readBusinessWallet(merchant.id),
    refetchInterval: focused ? 5000 : false,
  });
  const summary = useQuery({
    queryKey: ["business", merchant.id, "summary"],
    queryFn: () => client.readBusinessSummary(merchant.id),
    refetchInterval: focused ? 5000 : false,
  });
  const requests = useInfiniteQuery({
    queryKey: ["business", merchant.id, "requests"],
    queryFn: ({ pageParam }) =>
      client.readPaymentRequests(merchant.id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: focused ? 5000 : false,
  });

  const locked =
    merchant.status !== "ACTIVE" || wallet.data?.status === "LOCKED";
  const error = wallet.error || summary.error || requests.error;
  const fromServer = summary.isError ? undefined : summary.data;
  const allItems = requests.isError
    ? []
    : (requests.data?.pages.flatMap((page) => page.items) ?? []);
  const items = statusFilter
    ? allItems.filter((item) => item.status === statusFilter)
    : allItems;

  const refreshing =
    (wallet.isFetching && !wallet.isPending) ||
    (summary.isFetching && !summary.isPending) ||
    (requests.isFetching &&
      !requests.isPending &&
      !requests.isFetchingNextPage);

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        void wallet.refetch();
        void summary.refetch();
        void requests.refetch();
        void saved.refetch();
      }}
    >
      <BusinessHeading title="Take payments" showSwitch />

      {wallet.isPending ? (
        <HeroSkeleton />
      ) : (
        wallet.data &&
        !wallet.isError && (
          <HeroBalanceCard
            wallet={wallet.data}
            variant="business"
            label="Available business balance"
            locked={locked}
          />
        )
      )}

      {locked && (
        <Banner tone="warning" title="Business wallet locked">
          Creating new payment requests and refunds is disabled. You can still
          review existing requests.
        </Banner>
      )}

      {!!error && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Refresh business"
              onPress={() => {
                void wallet.refetch();
                void summary.refetch();
                void requests.refetch();
              }}
            />
          }
        >
          {describe(error)}
        </Banner>
      )}

      {fromServer && (
        <View style={styles.kpiGrid}>
          <View style={[styles.kpiCard, elevation.card]}>
            <Text style={styles.kpiLabel}>Received today (UTC)</Text>
            <Text style={[styles.kpiValue, { color: palette.successFg }]}>
              {formatVnd(fromServer.receivedToday)}
            </Text>
          </View>
          <View style={[styles.kpiCard, elevation.card]}>
            <Text style={styles.kpiLabel}>Paid today (UTC)</Text>
            <Text style={styles.kpiValue}>{fromServer.paidToday}</Text>
          </View>
          <View style={[styles.kpiCard, elevation.card]}>
            <Text style={styles.kpiLabel}>Pending requests</Text>
            <Text style={[styles.kpiValue, { color: palette.warningFg }]}>
              {fromServer.pendingRequests}
            </Text>
          </View>
          <View style={[styles.kpiCard, elevation.card]}>
            <Text style={styles.kpiLabel}>Refunded today (UTC)</Text>
            <Text style={styles.kpiValue}>
              {formatVnd(fromServer.refundedToday)}
            </Text>
          </View>
        </View>
      )}

      <Button
        label="Create payment request"
        icon={<Plus size={18} color={palette.onDark} />}
        disabled={locked || !wallet.data || wallet.isError}
        onPress={() => router.push("/business/create")}
      />

      {!!saved.data?.length && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            hapticLight();
            router.push("/business/saved");
          }}
          style={({ pressed }) => [
            styles.savedBanner,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.savedIcon}>
            <Clock size={18} color={palette.warningFg} />
          </View>
          <View style={styles.savedBody}>
            <Text style={styles.savedTitle}>
              Saved Commands ({saved.data.length} to check)
            </Text>
            <Text style={styles.savedSub}>
              Verify unconfirmed request or refund commands.
            </Text>
          </View>
          <ChevronRight size={18} color={palette.warningFg} />
        </Pressable>
      )}

      <View style={styles.requestsSection}>
        <SectionHeader title="Payment requests" />

        <FilterChips<StatusFilter>
          label="Status"
          value={statusFilter}
          options={statusFilters}
          setValue={setStatusFilter}
          scrollable
        />

        {requests.isPending && <CardSkeleton rows={3} />}

        {requests.data && !requests.isError && items.length === 0 && (
          <EmptyState
            icon={<QrCode size={24} color={palette.brandMid} />}
            title={
              statusFilter ? "No matching requests" : "No payment requests yet"
            }
            description={
              statusFilter
                ? "Clear the filter or load more requests to view others."
                : "Create a QR payment request to accept VND payments from customers."
            }
            actionLabel={statusFilter ? "Show all" : undefined}
            onAction={statusFilter ? () => setStatusFilter("") : undefined}
          />
        )}

        {items.length > 0 && (
          <Card tone="flush">
            {items.map((item, index) => {
              const badge = statusBadgeInfo(item.status);
              return (
                <Fragment key={item.id}>
                  {index > 0 && <Divider />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${item.description}, ${formatVnd(item.amount)}, ${requestStatus[item.status]}`}
                    onPress={() => {
                      hapticLight();
                      router.push({
                        pathname: "/business/requests/[id]",
                        params: { id: item.id },
                      });
                    }}
                    style={({ pressed }) => [
                      styles.requestRow,
                      pressed && styles.requestPressed,
                    ]}
                  >
                    <View style={styles.requestInfo}>
                      <Text numberOfLines={1} style={styles.requestDesc}>
                        {item.description}
                      </Text>
                      <Text style={styles.requestTime}>
                        {dateLabel(item.createdAt)}
                      </Text>
                    </View>
                    <View style={styles.requestRight}>
                      <Text style={styles.requestAmount}>
                        {formatVnd(item.amount)}
                      </Text>
                      <StatusBadge
                        label={requestStatus[item.status]}
                        tone={badge.tone}
                      />
                    </View>
                  </Pressable>
                </Fragment>
              );
            })}
          </Card>
        )}

        {requests.hasNextPage && (
          <Button
            variant="secondary"
            label="Load more requests"
            pending={requests.isFetchingNextPage}
            onPress={() => void requests.fetchNextPage()}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  kpiCard: {
    width: "48.6%",
    flexGrow: 1,
    backgroundColor: palette.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    padding: spacing.md + 2,
    gap: 4,
  },
  kpiLabel: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  kpiValue: {
    ...typography.sectionTitle,
    fontSize: 17,
    color: palette.brandDeep,
    fontVariant: ["tabular-nums"],
  },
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
  savedBody: {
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
  requestsSection: {
    gap: spacing.md,
  },
  requestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    backgroundColor: palette.card,
  },
  requestPressed: {
    backgroundColor: palette.subtle,
  },
  requestInfo: {
    flex: 1,
    gap: 3,
  },
  requestDesc: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
  },
  requestTime: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  requestRight: {
    alignItems: "flex-end",
    gap: 4,
  },
  requestAmount: {
    ...typography.rowTitle,
    color: palette.brandDeep,
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.78,
  },
});
