import { useQuery } from "@tanstack/react-query";
import { PlusCircle } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  Divider,
  KeyValueRow,
  Review,
  Screen,
  StatusBadge,
} from "../../src/components";
import { formatVnd } from "../../src/forms";
import { dateLabel } from "../../src/formatters";
import { describe, useWallet } from "../../src/personal";
import { useClient } from "../../src/runtime";
import { palette, radii, spacing, typography } from "../../src/theme/tokens";

export default function Fund() {
  const client = useClient();
  const quota = useQuery({
    queryKey: ["funding"],
    queryFn: client.readFundingCaps,
  });
  const balance = useWallet();
  const [review, setReview] = useState<{
    amount: string;
    epoch: string;
    walletId: string;
  }>();

  if (review) {
    return (
      <Review
        intent={{
          operationType: "DEMO_FUNDING",
          body: { amount: review.amount, currency: "VND" },
        }}
        epoch={review.epoch}
        walletId={review.walletId}
        edit={() => setReview(undefined)}
      />
    );
  }

  const data = quota.data;
  const wallet = balance.data;
  const reason =
    data &&
    wallet &&
    (wallet.status === "LOCKED"
      ? "This wallet is locked."
      : !data.enabled
        ? "Wallet top-up is unavailable."
        : BigInt(data.userRemaining) < BigInt(data.presetAmount)
          ? "Your top-up allowance is used up."
          : BigInt(data.environmentRemaining) < BigInt(data.presetAmount)
            ? "The system top-up allowance is used up."
            : undefined);

  return (
    <Screen
      stack
      refreshing={
        (quota.isFetching && !quota.isPending) ||
        (balance.isFetching && !balance.isPending)
      }
      onRefresh={() => {
        void quota.refetch();
        void balance.refetch();
      }}
      footer={
        data && wallet && !quota.isError && !balance.isError ? (
          <Button
            label="Review funding"
            disabled={!!reason}
            onPress={() =>
              setReview({
                amount: data.presetAmount,
                epoch: data.environmentEpoch,
                walletId: wallet.id,
              })
            }
          />
        ) : undefined
      }
    >
      {data && (
        <View style={styles.metaRow}>
          <StatusBadge
            label={reason ? "Unavailable" : "Available"}
            tone={reason ? "warning" : "success"}
          />
        </View>
      )}

      {(quota.isPending || balance.isPending) && <CardSkeleton rows={3} />}

      {(quota.isError || balance.isError) && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => {
                void quota.refetch();
                void balance.refetch();
              }}
            />
          }
        >
          {describe(quota.error ?? balance.error)}
        </Banner>
      )}

      {data && wallet && !quota.isError && !balance.isError && (
        <>
          <Card>
            <View style={styles.presetHeader}>
              <View style={styles.iconCircle}>
                <PlusCircle size={22} color={palette.brandMintDark} />
              </View>
              <View style={styles.presetTitleWrap}>
                <Text style={styles.presetLabel}>Preset wallet top-up</Text>
                <Text style={styles.presetAmount}>
                  {formatVnd(data.presetAmount)}
                </Text>
              </View>
            </View>

            <Divider />

            <View style={styles.kvGroup}>
              <KeyValueRow
                label="Your remaining allowance"
                value={formatVnd(data.userRemaining)}
                valueTone="strong"
              />
              <KeyValueRow
                label="Pool remaining"
                value={formatVnd(data.environmentRemaining)}
              />
              <KeyValueRow
                label="Next reset"
                value={dateLabel(data.nextResetAt)}
              />
            </View>
          </Card>

          <Banner tone="info">
            Top-up funds are credited directly to your available VND balance for
            transfers and QR payments.
          </Banner>

          {!!reason && <Banner tone="warning">{reason}</Banner>}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  presetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: radii.pill,
    backgroundColor: palette.brandMintSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  presetTitleWrap: {
    flex: 1,
    gap: 2,
  },
  presetLabel: {
    ...typography.captionBold,
    color: palette.inkSecondary,
  },
  presetAmount: {
    ...typography.amountMedium,
    color: palette.brandDeep,
  },
  kvGroup: {
    gap: spacing.md,
  },
});
