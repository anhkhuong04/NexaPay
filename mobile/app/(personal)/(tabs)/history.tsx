import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Clock, SearchX } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  ActivityGroupList,
  Banner,
  Button,
  CardSkeleton,
  EmptyState,
  FilterChips,
  Screen,
} from "../../../src/components";
import { hapticLight } from "../../../src/haptics";
import type { Activity } from "../../../src/money-contract";
import { describe, useSaved } from "../../../src/personal";
import { useClient } from "../../../src/runtime";
import { palette, radii, spacing, typography } from "../../../src/theme/tokens";

const directions = [
  ["", "All"],
  ["OUTGOING", "Sent"],
  ["INCOMING", "Received"],
  ["FUNDING", "Added funds"],
] as const;

const statuses = [
  ["", "All statuses"],
  ["SUCCEEDED", "Succeeded"],
  ["FAILED", "Declined"],
] as const;

export default function History() {
  const client = useClient();
  const saved = useSaved();
  const [direction, setDirection] = useState<Activity["direction"] | "">("");
  const [status, setStatus] = useState<Activity["status"] | "">("");
  const history = useInfiniteQuery({
    queryKey: ["history", direction, status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      client.readActivity(
        { direction: direction || undefined, status: status || undefined },
        pageParam,
      ),
    getNextPageParam: (page) => page.nextCursor,
  });

  const items = history.data?.pages.flatMap((page) => page.items) ?? [];
  const hasFilter = Boolean(direction || status);
  const pendingCount = saved.data?.length ?? 0;

  return (
    <Screen
      tab
      refreshing={
        (history.isFetching &&
          !history.isPending &&
          !history.isFetchingNextPage) ||
        (saved.isFetching && !saved.isPending)
      }
      onRefresh={() => {
        void history.refetch();
        void saved.refetch();
      }}
    >
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.title}>
          History
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            pendingCount
              ? `Saved Commands, ${pendingCount} to check`
              : "Saved Commands"
          }
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => {
            hapticLight();
            router.push("/saved");
          }}
          style={({ pressed }) => [
            styles.savedPill,
            pendingCount > 0 && styles.savedPillPending,
            pressed && styles.pressed,
          ]}
        >
          <Clock
            size={14}
            color={pendingCount > 0 ? palette.warningFg : palette.brandDeep}
            strokeWidth={2.2}
          />
          <Text
            style={[
              styles.savedText,
              pendingCount > 0 && styles.savedTextPending,
            ]}
          >
            {pendingCount > 0 ? `Saved (${pendingCount})` : "Saved Commands"}
          </Text>
        </Pressable>
      </View>

      <View style={styles.filters}>
        <FilterChips
          label="Direction"
          value={direction}
          options={directions}
          setValue={setDirection}
          scrollable
        />
        <FilterChips
          label="Status"
          value={status}
          options={statuses}
          setValue={setStatus}
          scrollable
        />
      </View>

      {history.isPending && <CardSkeleton rows={4} />}

      {history.isError && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Retry history"
              onPress={() => void history.refetch()}
            />
          }
        >
          {describe(history.error)}
        </Banner>
      )}

      {history.isSuccess && !items.length && (
        <EmptyState
          icon={<SearchX size={24} color={palette.brandMid} />}
          title="No transactions found"
          description={
            hasFilter
              ? "Try clearing your active filters to see all wallet activity."
              : "Your completed transfers, funding, and payments will appear here."
          }
          actionLabel={hasFilter ? "Reset filters" : undefined}
          onAction={
            hasFilter
              ? () => {
                  setDirection("");
                  setStatus("");
                }
              : undefined
          }
        />
      )}

      {items.length > 0 && <ActivityGroupList items={items} grouped />}

      {history.hasNextPage && (
        <Button
          variant="secondary"
          label="Load more transactions"
          pending={history.isFetchingNextPage}
          onPress={() => void history.fetchNextPage()}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  title: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
  },
  savedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radii.pill,
    minHeight: 38,
  },
  savedPillPending: {
    backgroundColor: palette.warningBg,
    borderColor: palette.warningBorder,
  },
  savedText: {
    ...typography.captionBold,
    color: palette.brandDeep,
  },
  savedTextPending: {
    color: palette.warningFg,
  },
  filters: {
    gap: spacing.md,
  },
  pressed: {
    opacity: 0.78,
  },
});
