import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import {
  BusinessHeading,
  useBusiness,
  useBusinessRequest,
} from "../../../../../src/business";
import {
  businessText,
  type MerchantPayment,
} from "../../../../../src/business-contract";
import {
  AmountInput,
  Banner,
  Button,
  Card,
  CardSkeleton,
  CommandReceiptCard,
  Divider,
  Input,
  KeyValueRow,
  Screen,
} from "../../../../../src/components";
import { formatVnd } from "../../../../../src/forms";
import { hapticSuccess, hapticWarning } from "../../../../../src/haptics";
import type { Command } from "../../../../../src/money-contract";
import {
  describe,
  usePersonal,
  useRefreshMoney,
} from "../../../../../src/personal";
import { useClient } from "../../../../../src/runtime";
import {
  palette,
  radii,
  spacing,
  typography,
} from "../../../../../src/theme/tokens";

function RefundForm({ payment }: { payment: MerchantPayment }) {
  const merchant = useBusiness();
  const client = useClient();
  const { money } = usePersonal();
  const refresh = useRefreshMoney();
  const context = useQuery({
    queryKey: ["business", "capabilities"],
    queryFn: client.readBusinessCaps,
  });
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [review, setReview] = useState<{ amount: string; note: string }>();
  const [receipt, setReceipt] = useState<Command>();
  const [unknown, setUnknown] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  function reviewRefund() {
    const clean = businessText(note, 140);
    if (clean === undefined) {
      setError("Enter a note of up to 140 characters.");
      return;
    }
    if (
      !/^[1-9]\d{0,8}$/.test(amount) ||
      BigInt(amount) > BigInt(payment.refundableAmount)
    ) {
      setError(
        `Enter a refund from 1 ₫ to ${formatVnd(payment.refundableAmount)}.`,
      );
      return;
    }
    setError(undefined);
    setReview({ amount, note: clean });
  }

  async function confirm() {
    if (!review || !context.data || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const result = await money.confirm(context.data.environmentEpoch, {
        operationType: "REFUND",
        merchantId: merchant.id,
        paymentId: payment.id,
        body: { ...review, currency: "VND" },
      });
      refresh();
      if (result.kind === "terminal") {
        setReceipt(result.command);
        if (result.command.status === "SUCCEEDED") {
          hapticSuccess();
        } else {
          hapticWarning();
        }
      }
      if (result.kind === "unknown") {
        hapticWarning();
        setUnknown(true);
      }
    } catch (problem) {
      hapticWarning();
      setError(describe(problem));
    } finally {
      setPending(false);
    }
  }

  if (receipt) {
    const succeeded = receipt.status === "SUCCEEDED";
    return (
      <Screen
        stack
        footer={
          <Button label="Back to request" onPress={() => router.back()} />
        }
      >
        <BusinessHeading title="Refund result" />
        <View style={styles.outcomeHead}>
          <View
            style={[
              styles.outcomeIcon,
              succeeded ? styles.successBg : styles.dangerBg,
            ]}
          >
            {succeeded ? (
              <CheckCircle2 size={28} color={palette.successFg} />
            ) : (
              <XCircle size={28} color={palette.dangerFg} />
            )}
          </View>
        </View>
        <CommandReceiptCard command={receipt} showDetails={false} />
      </Screen>
    );
  }

  if (unknown) {
    return (
      <Screen
        stack
        footer={
          <Button
            label="Open Saved Commands"
            onPress={() => router.replace("/business/saved")}
          />
        }
      >
        <BusinessHeading title="Result not confirmed" />
        <View style={styles.outcomeHead}>
          <View style={[styles.outcomeIcon, styles.warningBg]}>
            <Clock size={28} color={palette.warningFg} />
          </View>
        </View>
        <Banner tone="warning">
          Check the original refund command in Saved Commands before submitting
          another refund.
        </Banner>
      </Screen>
    );
  }

  if (review) {
    return (
      <Screen
        stack
        footer={
          <>
            {!!error && <Banner tone="error">{error}</Banner>}
            <Button
              label={`Confirm refund ${formatVnd(review.amount)}`}
              pending={pending}
              onPress={() => void confirm()}
            />
            <Button
              variant="secondary"
              label="Edit refund"
              disabled={pending}
              onPress={() => {
                setError(undefined);
                setReview(undefined);
              }}
            />
          </>
        }
      >
        <BusinessHeading title="Review refund" />
        <Card>
          <Text style={styles.reviewAmount}>{formatVnd(review.amount)}</Text>
          <Divider />
          <View style={styles.kvGroup}>
            <KeyValueRow
              label="To customer"
              value={payment.payerName}
              valueTone="strong"
            />
            <KeyValueRow
              label="Remaining after"
              value={formatVnd(
                (
                  BigInt(payment.refundableAmount) - BigInt(review.amount)
                ).toString(),
              )}
            />
            {!!review.note && <KeyValueRow label="Note" value={review.note} />}
          </View>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen stack>
      <BusinessHeading title="Refund payment" />

      <Card tone="subtle">
        <Text style={styles.remainingLabel}>Remaining refundable</Text>
        <Text style={styles.remainingAmount}>
          {formatVnd(payment.refundableAmount)}
        </Text>
        <Text style={styles.payerText}>To {payment.payerName}</Text>
      </Card>

      {context.isPending && <CardSkeleton rows={2} />}
      {context.isError && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => void context.refetch()}
            />
          }
        >
          {describe(context.error)}
        </Banner>
      )}

      {payment.refundableAmount === "0" || merchant.status !== "ACTIVE" ? (
        <Banner tone="warning">This payment cannot be refunded now.</Banner>
      ) : (
        <Card>
          <AmountInput
            label="Refund amount (VND)"
            value={amount}
            onChangeText={setAmount}
            maxLength={9}
            minAmount="1"
            maxAmount={payment.refundableAmount}
            extraAction={{
              label: "Use remaining",
              onPress: () => setAmount(payment.refundableAmount),
            }}
          />

          <Input
            label="Note (optional)"
            placeholder="Reason for refund"
            helper={`${Array.from(note.trim().normalize("NFC")).length} / 140 characters`}
            icon={<FileText size={18} color={palette.inkSecondary} />}
            value={note}
            onChangeText={setNote}
            maxLength={280}
          />

          {!!error && <Banner tone="error">{error}</Banner>}

          <Button
            label="Review refund"
            disabled={!context.data || context.isError}
            onPress={reviewRefund}
          />
        </Card>
      )}
    </Screen>
  );
}

function PaidRequest({ id }: { id: string }) {
  const request = useBusinessRequest(id);
  if (request.isPending) {
    return (
      <Screen stack>
        <BusinessHeading title="Refund payment" />
        <CardSkeleton rows={3} />
      </Screen>
    );
  }
  if (request.isError) {
    return (
      <Screen stack>
        <BusinessHeading title="Refund payment" />
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => void request.refetch()}
            />
          }
        >
          {describe(request.error)}
        </Banner>
      </Screen>
    );
  }
  return request.data.payment ? (
    <RefundForm payment={request.data.payment} />
  ) : (
    <Screen stack>
      <BusinessHeading title="Refund payment" />
      <Banner tone="warning">A completed payment is required.</Banner>
    </Screen>
  );
}

export default function RefundPayment() {
  const id = z.uuid().safeParse(useLocalSearchParams<{ id: string }>().id);
  return id.success ? (
    <PaidRequest id={id.data} />
  ) : (
    <Screen stack>
      <Banner tone="error">Invalid payment request.</Banner>
    </Screen>
  );
}

const styles = StyleSheet.create({
  outcomeHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  outcomeIcon: {
    width: 52,
    height: 52,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  successBg: {
    backgroundColor: palette.successBg,
  },
  dangerBg: {
    backgroundColor: palette.dangerBg,
  },
  warningBg: {
    backgroundColor: palette.warningBg,
  },
  reviewAmount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  kvGroup: {
    gap: spacing.md,
  },
  remainingLabel: {
    ...typography.captionBold,
    color: palette.inkSecondary,
  },
  remainingAmount: {
    ...typography.amountMedium,
    color: palette.brandDeep,
  },
  payerText: {
    ...typography.body,
    fontSize: 14,
    color: palette.inkSecondary,
  },
});
