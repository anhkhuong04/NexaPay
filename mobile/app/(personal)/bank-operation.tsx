import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import {
  bankName,
  bankStatus,
  heldForOperation,
  isOpenBankOperation,
} from "../../src/bank-contract";
import {
  Banner,
  Button,
  Card,
  CardSkeleton,
  CopyButton,
  Divider,
  KeyValueRow,
  Screen,
  StatusBadge,
  StatusTimeline,
} from "../../src/components";
import { formatVnd } from "../../src/forms";
import {
  bankDisplayName,
  dateLabel,
  shortenId,
  statusBadgeInfo,
} from "../../src/formatters";
import { describe } from "../../src/personal";
import { useClient } from "../../src/runtime";
import { palette, spacing, typography } from "../../src/theme/tokens";

function BankOperationDetail({ id }: { id: string }) {
  const client = useClient();
  const queries = useQueryClient();
  const focused = useIsFocused();
  const detail = useQuery({
    queryKey: ["bank-operation", id],
    queryFn: () => client.readBankDetail(id),
    refetchInterval: (query) =>
      focused && isOpenBankOperation(query.state.data) ? 3000 : false,
  });

  const operation = detail.data;
  const status = operation?.status;
  useEffect(() => {
    if (!status) return;
    for (const key of [
      "wallet",
      "recent-activity",
      "history",
      "bank-operations",
      "notifications",
      "unread-notifications",
    ]) {
      void queries.invalidateQueries({ queryKey: [key] });
    }
  }, [queries, status]);

  const badge = operation ? statusBadgeInfo(operation.status) : undefined;

  return (
    <Screen
      stack
      refreshing={detail.isFetching && !detail.isPending}
      onRefresh={() => void detail.refetch()}
      footer={
        <Button
          variant="secondary"
          label="Refresh status"
          pending={detail.isFetching}
          onPress={() => void detail.refetch()}
        />
      }
    >
      {detail.isPending && <CardSkeleton rows={4} />}
      {detail.isError && <Banner tone="error">{describe(detail.error)}</Banner>}

      {operation && badge && (
        <>
          <Card>
            <View style={styles.topRow}>
              <Text style={styles.opName}>
                {bankName[operation.operationType]}
              </Text>
              <StatusBadge
                label={bankStatus[operation.status]}
                tone={badge.tone}
              />
            </View>
            <Text selectable style={styles.amount}>
              {formatVnd(operation.amount)}
            </Text>

            <Divider />

            <StatusTimeline operation={operation} />
          </Card>

          {operation.status === "PENDING" && (
            <Banner tone="info">Waiting for confirmation from the bank.</Banner>
          )}

          {operation.reviewRequired && isOpenBankOperation(operation) && (
            <Banner tone="warning" title="Manual review in progress">
              Held funds stay reserved until the bank confirms the outcome.
            </Banner>
          )}

          {!!operation.failureMessage && (
            <Banner tone="error">{operation.failureMessage}</Banner>
          )}

          <Card>
            <View style={styles.kvGroup}>
              <KeyValueRow
                label="Bank"
                value={bankDisplayName(operation.bankName)}
              />
              <KeyValueRow label="Account" value={operation.accountLabel} />
              {operation.operationType === "MOCK_WITHDRAWAL" && (
                <KeyValueRow
                  label="Held for this withdrawal"
                  value={formatVnd(heldForOperation(operation))}
                  valueTone="strong"
                />
              )}
              <KeyValueRow
                label="Last updated"
                value={dateLabel(operation.updatedAt)}
              />
              <KeyValueRow
                label="Operation ID"
                value={shortenId(operation.operationId, 8, 6)}
                selectable
                trailing={
                  <CopyButton
                    compact
                    value={operation.operationId}
                    toastMessage="Operation ID copied"
                  />
                }
              />
              {operation.providerRef && (
                <KeyValueRow
                  label="Bank reference"
                  value={shortenId(operation.providerRef, 8, 6)}
                  selectable
                  trailing={
                    <CopyButton
                      compact
                      value={operation.providerRef}
                      toastMessage="Bank reference copied"
                    />
                  }
                />
              )}
            </View>
          </Card>
        </>
      )}
    </Screen>
  );
}

export default function Operation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = z.uuid().safeParse(id);
  return parsed.success ? (
    <BankOperationDetail id={parsed.data} />
  ) : (
    <Screen stack>
      <Banner tone="error">Invalid operation reference.</Banner>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  opName: {
    ...typography.label,
    color: palette.inkSecondary,
    flex: 1,
  },
  amount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  kvGroup: {
    gap: spacing.md,
  },
});
