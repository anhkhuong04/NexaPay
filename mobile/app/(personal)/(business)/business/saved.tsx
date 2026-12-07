import { router } from "expo-router";
import { CheckCircle2 } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BusinessHeading, useBusinessSaved } from "../../../../src/business";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  CommandReceiptCard,
  CopyButton,
  EmptyState,
  KeyValueRow,
  Screen,
  StatusBadge,
} from "../../../../src/components";
import { operationName, shortenId } from "../../../../src/formatters";
import { hapticSuccess, hapticWarning } from "../../../../src/haptics";
import type { Command, RecoveryRef } from "../../../../src/money-contract";
import {
  describe,
  usePersonal,
  useRefreshMoney,
} from "../../../../src/personal";
import { palette, spacing, typography } from "../../../../src/theme/tokens";

function Pending({
  item,
  received,
}: {
  item: RecoveryRef;
  received: (receipt: Command) => void;
}) {
  const { money } = usePersonal();
  const refresh = useRefreshMoney();
  const [pending, setPending] = useState(false);
  const [unobserved, setUnobserved] = useState(false);
  const [error, setError] = useState<string>();

  async function resolve(retry: boolean) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const result = retry ? await money.retry(item) : await money.check(item);
      setUnobserved(result.kind === "unknown");
      if (result.kind === "request") {
        hapticSuccess();
        router.replace({
          pathname: "/business/requests/[id]",
          params: { id: result.request.id },
        });
      }
      if (result.kind === "terminal") {
        hapticSuccess();
        received(result.command);
      }
      if (result.kind === "unknown") hapticWarning();
      if (result.kind !== "unknown") refresh();
    } catch (problem) {
      hapticWarning();
      setError(describe(problem));
      refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <Card style={styles.pendingCard}>
      <View style={styles.pendingHeader}>
        <Text style={styles.pendingTitle}>
          {operationName[item.operationType]}
        </Text>
        <StatusBadge label="Unconfirmed" tone="warning" icon="clock" />
      </View>

      <KeyValueRow
        label="Command key"
        value={shortenId(item.key, 8, 6)}
        selectable
        trailing={
          <CopyButton
            compact
            value={item.key}
            toastMessage="Command key copied"
          />
        }
      />

      {unobserved && (
        <Banner tone="warning">
          NexPay has yet to observe the command. Check again after reconnecting.
        </Banner>
      )}
      {!!error && <Banner tone="error">{error}</Banner>}

      <Button
        label="Check status"
        pending={pending}
        onPress={() => void resolve(false)}
      />
      {unobserved && money.hasDraft(item) && (
        <Button
          variant="secondary"
          label="Retry same command"
          disabled={pending}
          onPress={() => void resolve(true)}
        />
      )}
    </Card>
  );
}

export default function BusinessSaved() {
  const list = useBusinessSaved();
  const [receipt, setReceipt] = useState<Command>();

  return (
    <Screen
      stack
      refreshing={list.isFetching && !list.isPending}
      onRefresh={() => void list.refetch()}
      footer={
        <Button
          variant="secondary"
          label="Back to payment requests"
          onPress={() => router.dismissTo("/business")}
        />
      }
    >
      <BusinessHeading title="Saved Commands" />

      {receipt && <CommandReceiptCard command={receipt} showDetails={false} />}
      {list.isPending && <CardSkeleton rows={2} />}
      {list.isError && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => void list.refetch()}
            />
          }
        >
          {describe(list.error)}
        </Banner>
      )}

      {list.data?.length === 0 && !receipt && (
        <EmptyState
          icon={<CheckCircle2 size={24} color={palette.successFg} />}
          title="No commands to check"
          description="All payment requests and refund commands for this store are settled."
        />
      )}

      {list.data?.map((item) => (
        <Pending key={item.key} item={item} received={setReceipt} />
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pendingCard: {
    borderLeftWidth: 4,
    borderLeftColor: palette.warningFg,
  },
  pendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  pendingTitle: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
    flexShrink: 1,
  },
});
