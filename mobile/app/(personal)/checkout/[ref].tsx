import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Store } from "lucide-react-native";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { checkoutRef } from "../../../src/checkout-link";
import { useCheckoutNavigation } from "../../../src/checkout-navigation";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  CopyButton,
  Divider,
  KeyValueRow,
  Review,
  Screen,
  StatusBadge,
} from "../../../src/components";
import { formatVnd } from "../../../src/forms";
import { dateLabel, shortenId, statusBadgeInfo } from "../../../src/formatters";
import type { Checkout } from "../../../src/money-contract";
import { describe, useWallet } from "../../../src/personal";
import { useClient } from "../../../src/runtime";
import { palette, radii, spacing, typography } from "../../../src/theme/tokens";

const availability: Record<Checkout["status"], string> = {
  PENDING: "Awaiting payment",
  PAID: "Already paid",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
};

function CheckoutDetails({ publicRef }: { publicRef: string }) {
  const client = useClient();
  const invoice = useQuery({
    queryKey: ["checkout", publicRef],
    queryFn: async () => {
      const data = await client.readCheckout(publicRef);
      if (data.publicRef !== publicRef)
        throw new Error("NexPay returned a different payment request.");
      return data;
    },
  });
  const limits = useQuery({
    queryKey: ["payment-capabilities"],
    queryFn: client.readPaymentCaps,
  });
  const balance = useWallet();
  const [review, setReview] = useState<{
    invoice: Checkout;
    epoch: string;
    fee: string;
    walletId: string;
  }>();

  const reload = () => {
    void Promise.all([invoice.refetch(), limits.refetch(), balance.refetch()]);
  };

  if (review) {
    return (
      <Review
        intent={{
          operationType: "PAYMENT",
          publicRef,
          body: {
            amount: review.invoice.amount,
            currency: review.invoice.currency,
          },
        }}
        epoch={review.epoch}
        walletId={review.walletId}
        recipientName={review.invoice.merchantName}
        fee={review.fee}
        description={review.invoice.description}
        paymentStatus={availability[review.invoice.status]}
        edit={() => {
          setReview(undefined);
          reload();
        }}
        editLabel="Back to checkout"
      />
    );
  }

  const data = invoice.data;
  const wallet = balance.data;
  const caps = limits.data;
  const failure = invoice.error ?? balance.error ?? limits.error;
  const busy = invoice.isPending || balance.isPending || limits.isPending;
  const lowBalance =
    wallet &&
    data &&
    caps &&
    BigInt(wallet.availableBalance) < BigInt(data.amount) + BigInt(caps.fee);

  const unavailable =
    wallet?.status === "LOCKED"
      ? "Your wallet is locked."
      : lowBalance
        ? "Your available balance is too low for this payment."
        : undefined;

  const badge = data ? statusBadgeInfo(data.status) : undefined;
  const isFetching =
    (invoice.isFetching && !invoice.isPending) ||
    (balance.isFetching && !balance.isPending) ||
    (limits.isFetching && !limits.isPending);

  return (
    <Screen
      stack
      refreshing={isFetching}
      onRefresh={reload}
      footer={
        !busy ? (
          <>
            {data?.status === "PENDING" && wallet && caps && (
              <Button
                label="Review payment"
                disabled={!!unavailable || !!failure || invoice.isFetching}
                onPress={() =>
                  setReview({
                    invoice: data,
                    epoch: caps.environmentEpoch,
                    fee: caps.fee,
                    walletId: wallet.id,
                  })
                }
              />
            )}
            <Button
              variant="secondary"
              label="Refresh checkout"
              pending={
                invoice.isFetching || balance.isFetching || limits.isFetching
              }
              onPress={reload}
            />
          </>
        ) : undefined
      }
    >
      {data && badge && (
        <View style={styles.metaRow}>
          <StatusBadge label={availability[data.status]} tone={badge.tone} />
        </View>
      )}

      {busy && !failure && <CardSkeleton rows={4} />}
      {!!failure && <Banner tone="error">{describe(failure)}</Banner>}

      {data && (
        <Card>
          <View style={styles.merchantRow}>
            <View style={styles.merchantIcon}>
              <Store size={20} color={palette.brandDeep} />
            </View>
            <View style={styles.merchantInfo}>
              <Text style={styles.merchantLabel}>Merchant</Text>
              <Text style={styles.merchantName}>{data.merchantName}</Text>
            </View>
          </View>

          <Text selectable style={styles.amount}>
            {formatVnd(data.amount)}
          </Text>

          {!!data.description && (
            <Text style={styles.description}>{data.description}</Text>
          )}

          <Divider />

          <View style={styles.kvGroup}>
            <KeyValueRow label="Expires" value={dateLabel(data.expiresAt)} />
            <KeyValueRow
              label="Request ref"
              value={shortenId(data.publicRef, 8, 4)}
              selectable
              trailing={
                <CopyButton
                  compact
                  value={data.publicRef}
                  toastMessage="Payment reference copied"
                />
              }
            />
          </View>
        </Card>
      )}

      {wallet && (
        <Card tone="subtle">
          <KeyValueRow
            label="Paying from"
            value={`Personal (${shortenId(wallet.id, 6, 4)})`}
          />
          <KeyValueRow
            label="Available balance"
            value={formatVnd(wallet.availableBalance)}
            valueTone="strong"
          />
        </Card>
      )}

      {data?.status === "PENDING" && !!unavailable && (
        <Banner
          tone="warning"
          action={
            lowBalance && wallet?.status === "ACTIVE" ? (
              <Button
                size="sm"
                variant="secondary"
                label="Add funds"
                onPress={() => router.push("/fund")}
              />
            ) : undefined
          }
        >
          {unavailable}
        </Banner>
      )}
    </Screen>
  );
}

export default function CheckoutRoute() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const valid = checkoutRef(ref);
  const { consume } = useCheckoutNavigation();
  useEffect(() => {
    if (valid) consume(valid);
  }, [valid, consume]);

  if (!valid) {
    return (
      <Screen stack>
        <Banner tone="error">This payment reference is invalid.</Banner>
        <Button
          label="Back to wallet"
          onPress={() => router.dismissTo("/(personal)/(tabs)/wallet")}
        />
      </Screen>
    );
  }
  return <CheckoutDetails key={valid} publicRef={valid} />;
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  merchantRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  merchantIcon: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: palette.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  merchantInfo: {
    flex: 1,
    gap: 1,
  },
  merchantLabel: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  merchantName: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
  },
  amount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  description: {
    ...typography.body,
    fontSize: 14,
    color: palette.inkSecondary,
  },
  kvGroup: {
    gap: spacing.md,
  },
});
