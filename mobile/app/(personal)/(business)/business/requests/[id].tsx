import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { RotateCcw, XCircle } from "lucide-react-native";
import { Fragment, useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import {
  BusinessHeading,
  useBusiness,
  useBusinessRequest,
} from "../../../../../src/business";
import {
  requestStatus,
  type MerchantPayment,
} from "../../../../../src/business-contract";
import { checkoutConfig } from "../../../../../src/checkout-config";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  ConfirmModal,
  Divider,
  KeyValueRow,
  PaymentQrCard,
  Screen,
  SectionHeader,
  StatusBadge,
} from "../../../../../src/components";
import { formatVnd } from "../../../../../src/forms";
import {
  dateLabel,
  ratioPercentage,
  statusBadgeInfo,
} from "../../../../../src/formatters";
import { describe, useRefreshMoney } from "../../../../../src/personal";
import { useClient } from "../../../../../src/runtime";
import {
  palette,
  radii,
  spacing,
  typography,
} from "../../../../../src/theme/tokens";

function PaymentDetails({
  payment,
  locked,
}: {
  payment: MerchantPayment;
  locked: boolean;
}) {
  const client = useClient();
  const merchant = useBusiness();
  const refunds = useInfiniteQuery({
    queryKey: ["business", merchant.id, "refunds", payment.id],
    queryFn: ({ pageParam }) =>
      client.readRefunds(merchant.id, payment.id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });

  const items = refunds.data?.pages.flatMap((page) => page.items) ?? [];
  const refundedPct = ratioPercentage(payment.refundedAmount, payment.amount);
  const refundBadge = statusBadgeInfo(payment.refundStatus);

  return (
    <View style={styles.paymentBlock}>
      <Card>
        <View style={styles.paymentHeader}>
          <Text style={styles.paymentTitle}>Payment received</Text>
          {payment.refundStatus !== "NONE" && (
            <StatusBadge label={refundBadge.label} tone={refundBadge.tone} />
          )}
        </View>

        <View style={styles.kvGroup}>
          <KeyValueRow
            label="From"
            value={payment.payerName}
            valueTone="strong"
          />
          <KeyValueRow label="Paid at" value={dateLabel(payment.paidAt)} />
          <KeyValueRow
            label="Refunded"
            value={formatVnd(payment.refundedAmount)}
          />
          <KeyValueRow
            label="Remaining refundable"
            value={formatVnd(payment.refundableAmount)}
            valueTone="strong"
          />
        </View>

        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${refundedPct}%` }]} />
        </View>

        {payment.refundableAmount !== "0" && (
          <Button
            label="Refund payment"
            icon={<RotateCcw size={17} color={palette.onDark} />}
            disabled={locked}
            onPress={() =>
              router.push({
                pathname: "/business/refund/[id]",
                params: { id: payment.requestId },
              })
            }
          />
        )}
      </Card>

      {(items.length > 0 || refunds.isPending || refunds.isError) && (
        <View style={styles.refundList}>
          <SectionHeader title="Refund history" />
          {refunds.isPending && <CardSkeleton rows={2} />}
          {refunds.isError && (
            <Banner
              tone="error"
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  label="Reload refunds"
                  onPress={() => void refunds.refetch()}
                />
              }
            >
              {describe(refunds.error)}
            </Banner>
          )}
          {items.length > 0 && (
            <Card tone="flush">
              {items.map((item, index) => (
                <Fragment key={item.id}>
                  {index > 0 && <Divider />}
                  <View style={styles.refundRow}>
                    <View style={styles.refundInfo}>
                      <Text style={styles.refundAmount}>
                        {formatVnd(item.amount)}
                      </Text>
                      <Text style={styles.refundDate}>
                        {dateLabel(item.createdAt)}
                      </Text>
                    </View>
                    <StatusBadge
                      label={
                        item.status === "SUCCEEDED" ? "Completed" : "Declined"
                      }
                      tone={item.status === "SUCCEEDED" ? "success" : "danger"}
                    />
                  </View>
                </Fragment>
              ))}
            </Card>
          )}
          {refunds.hasNextPage && (
            <Button
              variant="secondary"
              label="Load more refunds"
              pending={refunds.isFetchingNextPage}
              onPress={() => void refunds.fetchNextPage()}
            />
          )}
        </View>
      )}
    </View>
  );
}

function RequestDetail({ id }: { id: string }) {
  const focused = useIsFocused();
  const client = useClient();
  const merchant = useBusiness();
  const refresh = useRefreshMoney();
  const detail = useBusinessRequest(id, focused);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelError, setCancelError] = useState<string>();
  const [shareError, setShareError] = useState<string>();

  const request = detail.data;
  const origin = checkoutConfig().origin;
  const link =
    origin && request ? `${origin}/pay/${request.publicRef}` : undefined;
  const badge = request ? statusBadgeInfo(request.status) : undefined;

  async function cancel() {
    if (cancelling) return;
    setCancelling(true);
    setCancelError(undefined);
    try {
      await client.cancelPaymentRequest(merchant.id, id);
      setConfirmCancel(false);
    } catch {
      setCancelError(
        "Cancellation result not confirmed. Check the latest request status.",
      );
      setConfirmCancel(false);
    } finally {
      await detail.refetch();
      refresh();
      setCancelling(false);
    }
  }

  async function share() {
    if (!link) return;
    setShareError(undefined);
    try {
      await Share.share({ message: link });
    } catch (problem) {
      setShareError(describe(problem));
    }
  }

  return (
    <Screen
      stack
      refreshing={detail.isFetching && !detail.isPending}
      onRefresh={() => {
        void detail.refetch();
        refresh();
      }}
      footer={
        <Button
          variant="secondary"
          label="Refresh status"
          pending={detail.isFetching || cancelling}
          onPress={() => {
            void detail.refetch();
            refresh();
          }}
        />
      }
    >
      <BusinessHeading title="Request details" />

      {detail.isPending && <CardSkeleton rows={4} />}
      {detail.isError && <Banner tone="error">{describe(detail.error)}</Banner>}
      {!!cancelError && request?.status === "PENDING" && (
        <Banner tone="error">{cancelError}</Banner>
      )}

      {request && badge && !detail.isError && (
        <>
          <Card>
            <View style={styles.statusRow}>
              <Text style={styles.description}>{request.description}</Text>
              <StatusBadge
                label={requestStatus[request.status]}
                tone={badge.tone}
              />
            </View>
            <Text selectable style={styles.amount}>
              {formatVnd(request.amount)}
            </Text>
            <Divider />
            <KeyValueRow label="Expires" value={dateLabel(request.expiresAt)} />
          </Card>

          {request.status === "PENDING" && (
            <>
              {link ? (
                <>
                  <PaymentQrCard
                    link={link}
                    merchantName={merchant.displayName}
                    amount={request.amount}
                    description={request.description}
                    onShare={() => void share()}
                  />
                  {!!shareError && <Banner tone="error">{shareError}</Banner>}
                </>
              ) : (
                <Banner tone="error">
                  Configure the checkout origin to display the payment QR.
                </Banner>
              )}

              <Button
                variant="dangerOutline"
                label="Cancel request"
                icon={<XCircle size={18} color={palette.dangerFg} />}
                pending={cancelling}
                onPress={() => {
                  setCancelError(undefined);
                  setConfirmCancel(true);
                }}
              />
            </>
          )}

          {request.payment && (
            <PaymentDetails
              payment={request.payment}
              locked={merchant.status !== "ACTIVE"}
            />
          )}
        </>
      )}

      <ConfirmModal
        visible={confirmCancel}
        title="Cancel payment request?"
        message="This QR code and checkout link will stop accepting payment immediately."
        confirmLabel="Confirm cancellation"
        cancelLabel="Keep request"
        destructive
        pending={cancelling}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => void cancel()}
      />
    </Screen>
  );
}

export default function RequestDetails() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = z.uuid().safeParse(params.id);
  return id.success ? (
    <RequestDetail id={id.data} />
  ) : (
    <Screen stack>
      <BusinessHeading title="Request details" />
      <Banner tone="error">Invalid request reference.</Banner>
    </Screen>
  );
}

const styles = StyleSheet.create({
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  amount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  description: {
    ...typography.body,
    fontSize: 15,
    color: palette.inkSecondary,
    flex: 1,
  },
  paymentBlock: {
    gap: spacing.lg,
  },
  paymentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  paymentTitle: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
  },
  kvGroup: {
    gap: spacing.md,
  },
  progressTrack: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: palette.subtle,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: radii.pill,
    backgroundColor: palette.infoFg,
  },
  refundList: {
    gap: spacing.md,
  },
  refundRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
  },
  refundInfo: {
    flex: 1,
    gap: 2,
  },
  refundAmount: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
    fontVariant: ["tabular-nums"],
  },
  refundDate: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
});
