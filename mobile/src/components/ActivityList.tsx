import { router } from "expo-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Landmark,
  PlusCircle,
  RotateCcw,
  ShoppingBag,
} from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  activityTitle,
  formatSignedVnd,
  groupByDate,
  timeLabel,
} from "../formatters";
import { hapticLight } from "../haptics";
import type { Activity, ActivityType } from "../money-contract";
import { palette, radii, spacing, typography } from "../theme/tokens";
import { Card, Divider } from "./primitives";

export function detailLink(type: ActivityType, id: string) {
  return type === "MOCK_DEPOSIT" || type === "MOCK_WITHDRAWAL"
    ? { pathname: "/bank-operation" as const, params: { id } }
    : { pathname: "/transaction" as const, params: { type, id } };
}

function activityIcon(item: Activity) {
  if (item.status === "FAILED") {
    const failedIcon =
      item.operationType === "MOCK_DEPOSIT" ||
      item.operationType === "MOCK_WITHDRAWAL" ? (
        <Landmark size={18} color={palette.dangerFg} />
      ) : item.operationType === "PAYMENT" ? (
        <ShoppingBag size={18} color={palette.dangerFg} />
      ) : (
        <ArrowUpRight size={18} color={palette.dangerFg} />
      );
    return { bg: palette.dangerBg, icon: failedIcon };
  }

  switch (item.operationType) {
    case "DEMO_FUNDING":
      return {
        bg: palette.brandMintSoft,
        icon: <PlusCircle size={18} color={palette.brandMintDark} />,
      };
    case "TRANSFER":
      return item.direction === "INCOMING"
        ? {
            bg: palette.successBg,
            icon: <ArrowDownLeft size={18} color={palette.successFg} />,
          }
        : {
            bg: palette.brandSoft,
            icon: <ArrowUpRight size={18} color={palette.brandDeep} />,
          };
    case "PAYMENT":
      return item.direction === "INCOMING"
        ? {
            bg: palette.successBg,
            icon: <ShoppingBag size={18} color={palette.successFg} />,
          }
        : {
            bg: palette.brandSoft,
            icon: <ShoppingBag size={18} color={palette.brandDeep} />,
          };
    case "REFUND":
      return {
        bg: palette.infoBg,
        icon: <RotateCcw size={18} color={palette.infoFg} />,
      };
    case "MOCK_DEPOSIT":
      return {
        bg: palette.successBg,
        icon: <Landmark size={18} color={palette.successFg} />,
      };
    case "MOCK_WITHDRAWAL":
      return {
        bg: palette.brandSoft,
        icon: <Landmark size={18} color={palette.brandDeep} />,
      };
  }
}

export function ActivityRow({
  item,
  showDate = false,
}: {
  item: Activity;
  showDate?: boolean;
}) {
  const title = activityTitle(item);
  const amount = formatSignedVnd(item.amount, item.direction, item.status);
  const badge = activityIcon(item);
  const failed = item.status === "FAILED";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${amount.text}, ${failed ? "Declined" : "Succeeded"}`}
      onPress={() => {
        hapticLight();
        router.push(detailLink(item.operationType, item.id));
      }}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={[styles.iconCircle, { backgroundColor: badge.bg }]}>
        {badge.icon}
      </View>
      <View style={styles.middle}>
        <Text numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        <View style={styles.metaLine}>
          <Text style={styles.time}>
            {showDate
              ? `${new Date(item.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${timeLabel(item.createdAt)}`
              : timeLabel(item.createdAt)}
          </Text>
          {failed && (
            <View style={styles.failedPill}>
              <Text style={styles.failedText}>Declined</Text>
            </View>
          )}
        </View>
      </View>
      <Text
        style={[
          styles.amount,
          amount.tone === "credit" && styles.amountCredit,
          failed && styles.amountFailed,
        ]}
      >
        {amount.text}
      </Text>
    </Pressable>
  );
}

export function ActivityGroupList({
  items,
  grouped = true,
}: {
  items: readonly Activity[];
  grouped?: boolean;
}) {
  if (!grouped) {
    return (
      <Card tone="flush">
        {items.map((item, index) => (
          <Fragment key={item.id}>
            {index > 0 && <Divider />}
            <ActivityRow item={item} showDate />
          </Fragment>
        ))}
      </Card>
    );
  }

  const groups = groupByDate(items, (item) => item.createdAt);
  return (
    <View style={styles.groups}>
      {groups.map((group) => (
        <View key={group.title} style={styles.group}>
          <Text style={styles.groupTitle}>{group.title}</Text>
          <Card tone="flush">
            {group.items.map((item, index) => (
              <Fragment key={item.id}>
                {index > 0 && <Divider />}
                <ActivityRow item={item} />
              </Fragment>
            ))}
          </Card>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  groups: {
    gap: spacing.lg,
  },
  group: {
    gap: spacing.sm,
  },
  groupTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: palette.inkSecondary,
    paddingHorizontal: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    minHeight: 68,
    backgroundColor: palette.card,
  },
  rowPressed: {
    backgroundColor: palette.subtle,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  middle: {
    flex: 1,
    gap: 3,
  },
  title: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
  },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  time: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  failedPill: {
    backgroundColor: palette.dangerBg,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: radii.pill,
  },
  failedText: {
    ...typography.captionBold,
    fontSize: 11,
    color: palette.dangerFg,
  },
  amount: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
    fontVariant: ["tabular-nums"],
    textAlign: "right",
    flexShrink: 0,
  },
  amountCredit: {
    color: palette.successFg,
  },
  amountFailed: {
    color: palette.inkSecondary,
    textDecorationLine: "line-through",
  },
});
