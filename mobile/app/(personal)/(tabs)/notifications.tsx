import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import {
  AlertTriangle,
  BellOff,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  XCircle,
} from "lucide-react-native";
import { Fragment } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  Divider,
  EmptyState,
  Screen,
} from "../../../src/components";
import { formatVnd } from "../../../src/forms";
import { dateLabel } from "../../../src/formatters";
import { hapticLight, hapticSuccess } from "../../../src/haptics";
import { notificationDestination } from "../../../src/notification-contract";
import { describe } from "../../../src/personal";
import { useClient } from "../../../src/runtime";
import { palette, radii, spacing, typography } from "../../../src/theme/tokens";

const labels: Record<string, string> = {
  "funding.succeeded": "Wallet top-up received",
  "transfer.succeeded": "Transfer completed",
  "payment.succeeded": "Payment completed",
  "refund.succeeded": "Refund completed",
  "deposit.accepted": "Bank deposit accepted",
  "deposit.succeeded": "Bank deposit completed",
  "deposit.failed": "Bank deposit failed",
  "withdrawal.accepted": "Bank withdrawal accepted",
  "withdrawal.succeeded": "Bank withdrawal completed",
  "withdrawal.failed": "Bank withdrawal failed",
  "mockbank.needs_review": "Bank operation needs review",
};

function notificationVisual(type: string) {
  if (type.endsWith(".failed")) {
    return {
      bg: palette.dangerBg,
      icon: <XCircle size={18} color={palette.dangerFg} />,
    };
  }
  if (type === "mockbank.needs_review") {
    return {
      bg: palette.warningBg,
      icon: <AlertTriangle size={18} color={palette.warningFg} />,
    };
  }
  if (type.endsWith(".accepted")) {
    return {
      bg: palette.infoBg,
      icon: <Clock size={18} color={palette.infoFg} />,
    };
  }
  return {
    bg: palette.successBg,
    icon: <CheckCircle2 size={18} color={palette.successFg} />,
  };
}

export default function Notifications() {
  const client = useClient();
  const queries = useQueryClient();
  const focused = useIsFocused();
  const inbox = useInfiniteQuery({
    queryKey: ["notifications"],
    queryFn: ({ pageParam }) => client.readNotifications(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: focused ? 5000 : false,
  });
  const unread = useQuery({
    queryKey: ["unread-notifications"],
    queryFn: client.readUnread,
    refetchInterval: focused ? 5000 : false,
  });

  const invalidateAll = async () => {
    await Promise.all([
      queries.invalidateQueries({ queryKey: ["notifications"] }),
      queries.invalidateQueries({ queryKey: ["unread-notifications"] }),
    ]);
  };

  const markOne = useMutation({
    mutationFn: client.markRead,
    onSuccess: invalidateAll,
  });

  const markAll = useMutation({
    mutationFn: async () => {
      const ids = new Set<string>();
      let cursor: string | null = null;
      for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
        const page = await client.readNotifications(cursor, {
          unread: true,
          limit: 100,
        });
        for (const item of page.items) {
          ids.add(item.id);
        }
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      const list = Array.from(ids);
      for (let i = 0; i < list.length; i += 10) {
        const results = await Promise.allSettled(
          list.slice(i, i + 10).map((id) => client.markRead(id)),
        );
        const rejected = results.find(
          (result): result is PromiseRejectedResult =>
            result.status === "rejected",
        );
        if (rejected) throw rejected.reason;
      }
    },
    onSuccess: async () => {
      hapticSuccess();
      await invalidateAll();
    },
  });

  const items = inbox.data?.pages.flatMap((page) => page.items) ?? [];
  const hasUnread =
    (unread.data?.count ?? 0) > 0 || items.some((item) => !item.readAt);
  const refreshing =
    inbox.isFetching && !inbox.isPending && !inbox.isFetchingNextPage;

  return (
    <Screen
      tab
      refreshing={refreshing}
      onRefresh={() => {
        void inbox.refetch();
        void unread.refetch();
      }}
    >
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.title}>
          Notifications
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mark all notifications as read"
          accessibilityState={{
            disabled: !hasUnread || markAll.isPending,
            busy: markAll.isPending,
          }}
          disabled={!hasUnread || markAll.isPending}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => {
            hapticLight();
            markAll.mutate();
          }}
          style={({ pressed }) => [
            styles.markAllBtn,
            (!hasUnread || markAll.isPending) && styles.markAllDisabled,
            pressed && hasUnread && !markAll.isPending && styles.pressed,
          ]}
        >
          {markAll.isPending ? (
            <ActivityIndicator size="small" color={palette.brandMid} />
          ) : (
            <CheckCheck size={15} color={palette.brandMid} strokeWidth={2.2} />
          )}
          <Text style={styles.markAllText}>Mark all read</Text>
        </Pressable>
      </View>

      {inbox.isPending && <CardSkeleton rows={4} />}
      {inbox.isError && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Retry"
              onPress={() => void inbox.refetch()}
            />
          }
        >
          {describe(inbox.error)}
        </Banner>
      )}
      {markOne.isError && (
        <Banner tone="error">{describe(markOne.error)}</Banner>
      )}
      {markAll.isError && (
        <Banner tone="error">{describe(markAll.error)}</Banner>
      )}

      {inbox.isSuccess && !items.length && (
        <EmptyState
          icon={<BellOff size={24} color={palette.brandMid} />}
          title="No notifications yet"
          description="Updates about transfers, QR payments, refunds, and bank transfers will appear here."
        />
      )}

      {items.length > 0 && (
        <Card tone="flush">
          {items.map((item, index) => {
            const destination = notificationDestination(item.link);
            const unreadItem = !item.readAt;
            const visual = notificationVisual(item.type);
            const title = labels[item.type] ?? "Wallet update";
            const tappable = Boolean(destination || unreadItem);

            return (
              <Fragment key={item.id}>
                {index > 0 && <Divider />}
                <Pressable
                  accessibilityRole={tappable ? "button" : "text"}
                  accessibilityLabel={`${title}${item.amount ? `, ${formatVnd(item.amount)}` : ""}, ${unreadItem ? "Unread" : "Read"}`}
                  disabled={!tappable}
                  onPress={() => {
                    hapticLight();
                    if (unreadItem) {
                      markOne.mutate(item.id);
                    }
                    if (destination) {
                      router.push(destination);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    unreadItem && styles.rowUnread,
                    pressed && tappable && styles.rowPressed,
                  ]}
                >
                  <View
                    style={[styles.iconBox, { backgroundColor: visual.bg }]}
                  >
                    {visual.icon}
                  </View>

                  <View style={styles.middle}>
                    <View style={styles.titleLine}>
                      {unreadItem && <View style={styles.unreadDot} />}
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.itemTitle,
                          unreadItem && styles.itemTitleUnread,
                        ]}
                      >
                        {title}
                      </Text>
                    </View>
                    <Text style={styles.time}>
                      {dateLabel(item.occurredAt)}
                    </Text>
                  </View>

                  <View style={styles.right}>
                    {!!item.amount && (
                      <Text
                        style={[
                          styles.amount,
                          unreadItem && styles.amountUnread,
                        ]}
                      >
                        {formatVnd(item.amount)}
                      </Text>
                    )}
                    {destination && (
                      <ChevronRight size={16} color={palette.inkTertiary} />
                    )}
                  </View>
                </Pressable>
              </Fragment>
            );
          })}
        </Card>
      )}

      {inbox.hasNextPage && (
        <Button
          variant="secondary"
          label="Load more notifications"
          pending={inbox.isFetchingNextPage}
          onPress={() => void inbox.fetchNextPage()}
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
    flexShrink: 1,
  },
  markAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.pill,
    minHeight: 36,
  },
  markAllDisabled: {
    opacity: 0.45,
  },
  markAllText: {
    ...typography.captionBold,
    fontSize: 12,
    color: palette.brandMid,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 1,
    minHeight: 66,
    backgroundColor: palette.card,
  },
  rowUnread: {
    backgroundColor: palette.brandMintSoft,
  },
  rowPressed: {
    backgroundColor: palette.subtle,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  middle: {
    flex: 1,
    gap: 2,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 99,
    backgroundColor: palette.brandMintDark,
    flexShrink: 0,
  },
  itemTitle: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: palette.inkPrimary,
    flexShrink: 1,
  },
  itemTitleUnread: {
    fontFamily: typography.label.fontFamily,
    color: palette.brandDeep,
  },
  time: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  amount: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: palette.inkPrimary,
    fontVariant: ["tabular-nums"],
  },
  amountUnread: {
    fontFamily: typography.label.fontFamily,
    color: palette.brandDeep,
  },
  pressed: {
    opacity: 0.76,
  },
});
