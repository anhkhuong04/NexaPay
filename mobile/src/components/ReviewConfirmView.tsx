import { router } from "expo-router";
import { CheckCircle2, Clock, XCircle } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatVnd } from "../forms";
import { dateLabel, initialsOf, operationName, shortenId } from "../formatters";
import { hapticSuccess, hapticWarning } from "../haptics";
import type { Outcome } from "../money-actions";
import { money, type Command, type Intent } from "../money-contract";
import { describe, usePersonal, useRefreshMoney } from "../personal";
import { palette, radii, spacing, typography } from "../theme/tokens";
import { detailLink } from "./ActivityList";
import {
  Banner,
  Button,
  Card,
  CopyButton,
  Divider,
  KeyValueRow,
  Screen,
  StatusBadge,
} from "./primitives";

function addIntegerStrings(a: string, b: string): string {
  try {
    return (BigInt(a) + BigInt(b)).toString();
  } catch {
    return a;
  }
}

export function CommandReceiptCard({
  command,
  showDetails = true,
}: {
  command: Command;
  showDetails?: boolean;
}) {
  const succeeded = command.status === "SUCCEEDED";
  const amount = money.safeParse(command.result.amount);
  const payment = command.operationType === "PAYMENT";
  const merchant = command.result.recipientName;
  const note = command.result.note;
  const paymentId = command.result.paymentId;
  const refValue =
    payment && typeof paymentId === "string" ? paymentId : command.resourceId;
  const refLabel =
    payment && typeof paymentId === "string" ? "Payment ref" : "Reference";

  return (
    <Card>
      <View style={styles.receiptTop}>
        <Text style={styles.receiptType}>
          {operationName[command.operationType]}
        </Text>
        <StatusBadge
          label={succeeded ? "Succeeded" : "Declined"}
          tone={succeeded ? "success" : "danger"}
        />
      </View>

      {amount.success && (
        <Text selectable style={styles.receiptAmount}>
          {formatVnd(amount.data)}
        </Text>
      )}

      {!succeeded && (
        <Banner tone="error">
          {command.error.message ?? "NexPay declined this command."}
        </Banner>
      )}

      <Divider />

      <View style={styles.kvGroup}>
        {payment && typeof merchant === "string" && (
          <KeyValueRow label="Merchant" value={merchant} valueTone="strong" />
        )}
        {payment && typeof note === "string" && !!note && (
          <KeyValueRow label="Description" value={note} />
        )}
        <KeyValueRow label="Time" value={dateLabel(command.createdAt)} />
        <KeyValueRow
          label={refLabel}
          value={shortenId(refValue, 8, 6)}
          selectable
          trailing={
            <CopyButton
              compact
              value={refValue}
              toastMessage={`${refLabel} copied`}
              accessibilityLabel={`Copy ${refLabel}`}
            />
          }
        />
      </View>

      {showDetails && (
        <Button
          size="sm"
          variant="secondary"
          label="View transaction details"
          onPress={() =>
            router.push(detailLink(command.operationType, command.resourceId))
          }
        />
      )}
    </Card>
  );
}

export function Review({
  intent,
  epoch,
  walletId,
  recipientName,
  fee,
  description,
  paymentStatus,
  edit,
  editLabel = "Edit details",
}: {
  intent: Intent;
  epoch: string;
  walletId: string;
  recipientName?: string;
  fee?: string;
  description?: string;
  paymentStatus?: string;
  edit: () => void;
  editLabel?: string;
}) {
  const { money: moneyActions } = usePersonal();
  const refresh = useRefreshMoney();
  const [outcome, setOutcome] = useState<Outcome>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const funding = intent.operationType === "DEMO_FUNDING";
  const title =
    intent.operationType === "PAYMENT"
      ? "Review payment"
      : funding
        ? "Review top-up"
        : "Review transfer";
  const amount = formatVnd(intent.body.amount);
  const totalDebit =
    fee !== undefined
      ? formatVnd(addIntegerStrings(intent.body.amount, fee))
      : amount;

  async function confirm() {
    setError(undefined);
    setPending(true);
    try {
      const result = await moneyActions.confirm(epoch, intent);
      setOutcome(result);
      refresh();
      if (result.kind === "terminal" && result.command.status === "SUCCEEDED") {
        hapticSuccess();
      } else {
        hapticWarning();
      }
    } catch (failure) {
      hapticWarning();
      setError(describe(failure));
    } finally {
      setPending(false);
    }
  }

  if (outcome) {
    const isTerminal = outcome.kind === "terminal";
    const isSuccess = isTerminal && outcome.command.status === "SUCCEEDED";
    const isFailed = isTerminal && outcome.command.status === "FAILED";

    return (
      <Screen
        stack
        footer={
          <>
            {outcome.kind === "unknown" && (
              <Button
                label="Open Saved Commands"
                onPress={() => router.replace("/saved")}
              />
            )}
            {isFailed && <Button label={editLabel} onPress={edit} />}
            <Button
              variant={isSuccess ? "primary" : "secondary"}
              label="Back to wallet"
              onPress={() => router.dismissTo("/(personal)/(tabs)/wallet")}
            />
          </>
        }
      >
        <View style={styles.outcomeHeader}>
          <View
            style={[
              styles.outcomeIcon,
              isSuccess
                ? styles.outcomeSuccess
                : isFailed
                  ? styles.outcomeDanger
                  : styles.outcomeWarning,
            ]}
          >
            {isSuccess ? (
              <CheckCircle2 size={32} color={palette.successFg} />
            ) : isFailed ? (
              <XCircle size={32} color={palette.dangerFg} />
            ) : (
              <Clock size={32} color={palette.warningFg} />
            )}
          </View>
          <Text accessibilityRole="header" style={styles.outcomeTitle}>
            {isSuccess
              ? funding
                ? "Top-up completed"
                : intent.operationType === "PAYMENT"
                  ? "Payment completed"
                  : "Transfer completed"
              : isFailed
                ? "Command declined"
                : "Result not confirmed"}
          </Text>
        </View>

        {isTerminal ? (
          <CommandReceiptCard command={outcome.command} />
        ) : (
          <Banner tone="warning" title="Confirmation pending">
            NexPay has not confirmed this result yet. Open Saved Commands to
            check the original command before starting a new one.
          </Banner>
        )}
      </Screen>
    );
  }

  return (
    <Screen
      stack
      footer={
        <>
          {!!error && <Banner tone="error">{error}</Banner>}
          <Button
            label={`Confirm ${amount}`}
            pending={pending}
            onPress={() => void confirm()}
          />
          <Button
            variant="secondary"
            label={editLabel}
            disabled={pending}
            onPress={edit}
          />
        </>
      }
    >
      <Text accessibilityRole="header" style={styles.screenTitle}>
        {title}
      </Text>

      <Card style={styles.heroSummary}>
        {recipientName && (
          <View style={styles.recipientChip}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initialsOf(recipientName)}</Text>
            </View>
            <View style={styles.recipientText}>
              <Text style={styles.recipientLabel}>To</Text>
              <Text style={styles.recipientName}>{recipientName}</Text>
            </View>
          </View>
        )}

        <Text selectable style={styles.reviewAmount}>
          {amount}
        </Text>

        {!!description && <Text style={styles.description}>{description}</Text>}
        {!!paymentStatus && <StatusBadge label={paymentStatus} tone="info" />}

        <Divider />

        <View style={styles.kvGroup}>
          {intent.operationType === "TRANSFER" && (
            <KeyValueRow
              label="Recipient wallet"
              value={shortenId(intent.body.destinationWalletId, 8, 4)}
              selectable
              trailing={
                <CopyButton
                  compact
                  value={intent.body.destinationWalletId}
                  toastMessage="Recipient wallet ID copied"
                />
              }
            />
          )}
          <KeyValueRow
            label={funding ? "To wallet" : "From wallet"}
            value={shortenId(walletId, 8, 4)}
            selectable
            trailing={
              <CopyButton
                compact
                value={walletId}
                toastMessage="Wallet ID copied"
              />
            }
          />
          {fee !== undefined && (
            <KeyValueRow
              label="Fee"
              value={fee === "0" ? "Free (0 ₫)" : formatVnd(fee)}
              valueTone={fee === "0" ? "success" : "default"}
            />
          )}
          {!funding && (
            <KeyValueRow
              label="Total debit"
              value={totalDebit}
              valueTone="strong"
            />
          )}
          {intent.operationType === "TRANSFER" && !!intent.body.note && (
            <KeyValueRow label="Note" value={intent.body.note} />
          )}
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screenTitle: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
  },
  heroSummary: {
    gap: spacing.md,
  },
  recipientChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: palette.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    ...typography.label,
    color: palette.brandDeep,
  },
  recipientText: {
    flex: 1,
    gap: 1,
  },
  recipientLabel: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  recipientName: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
  },
  reviewAmount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  description: {
    ...typography.body,
    color: palette.inkSecondary,
    fontSize: 14,
  },
  kvGroup: {
    gap: spacing.md,
  },
  receiptTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  receiptType: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
  },
  receiptAmount: {
    ...typography.amountMedium,
    color: palette.brandDeep,
  },
  outcomeHeader: {
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  outcomeIcon: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  outcomeSuccess: {
    backgroundColor: palette.successBg,
  },
  outcomeDanger: {
    backgroundColor: palette.dangerBg,
  },
  outcomeWarning: {
    backgroundColor: palette.warningBg,
  },
  outcomeTitle: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
    textAlign: "center",
  },
});
