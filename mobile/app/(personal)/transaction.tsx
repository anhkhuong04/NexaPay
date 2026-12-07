import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { CheckCircle2, XCircle } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import { z } from "zod";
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
} from "../../src/components";
import { formatVnd } from "../../src/forms";
import {
  dateLabel,
  humanErrorCode,
  operationName,
  shortenId,
} from "../../src/formatters";
import { activityOperation } from "../../src/money-contract";
import { describe } from "../../src/personal";
import { useClient } from "../../src/runtime";
import { palette, radii, spacing, typography } from "../../src/theme/tokens";

export default function Transaction() {
  const params = useLocalSearchParams();
  const client = useClient();
  const link = z
    .object({ type: activityOperation, id: z.uuid() })
    .safeParse(params);
  const query = useQuery({
    queryKey: ["transaction", params.type, params.id],
    queryFn: () => {
      if (!link.success) throw new Error("Invalid transaction reference.");
      return client.readTransaction(link.data.type, link.data.id);
    },
    enabled: link.success,
  });

  const item = query.data;
  const succeeded = item?.status === "SUCCEEDED";

  return (
    <Screen
      stack
      refreshing={query.isFetching && !query.isPending}
      onRefresh={link.success ? () => void query.refetch() : undefined}
      footer={
        <>
          {link.success && (
            <Button
              variant="secondary"
              label="Check latest status"
              pending={query.isFetching}
              onPress={() => void query.refetch()}
            />
          )}
          <Button
            variant="ghost"
            label="Open Saved Commands"
            onPress={() => router.push("/saved")}
          />
        </>
      }
    >
      {!link.success && (
        <Banner tone="error">Invalid transaction reference.</Banner>
      )}
      {link.success && query.isPending && <CardSkeleton rows={4} />}
      {query.isError && <Banner tone="error">{describe(query.error)}</Banner>}

      {item && (
        <>
          <View style={styles.hero}>
            <View
              style={[
                styles.iconCircle,
                succeeded ? styles.successBg : styles.dangerBg,
              ]}
            >
              {succeeded ? (
                <CheckCircle2 size={28} color={palette.successFg} />
              ) : (
                <XCircle size={28} color={palette.dangerFg} />
              )}
            </View>
            <Text style={styles.opName}>
              {operationName[item.operationType]}
            </Text>
            <Text selectable style={styles.amount}>
              {formatVnd(item.amount)}
            </Text>
            <View style={styles.badges}>
              <StatusBadge
                label={succeeded ? "Succeeded" : "Declined"}
                tone={succeeded ? "success" : "danger"}
              />
            </View>
          </View>

          <Card>
            <View style={styles.kvGroup}>
              <KeyValueRow label="Time" value={dateLabel(item.createdAt)} />
              {!!item.senderName && (
                <KeyValueRow
                  label="From"
                  value={item.senderName}
                  valueTone="strong"
                />
              )}
              {!!item.recipientName && (
                <KeyValueRow
                  label="To"
                  value={item.recipientName}
                  valueTone="strong"
                />
              )}
              {!!item.sourceWalletId && (
                <KeyValueRow
                  label="Source wallet"
                  value={shortenId(item.sourceWalletId, 8, 4)}
                  selectable
                  trailing={
                    <CopyButton
                      compact
                      value={item.sourceWalletId}
                      toastMessage="Source wallet ID copied"
                    />
                  }
                />
              )}
              {!!item.destinationWalletId && (
                <KeyValueRow
                  label="Destination wallet"
                  value={shortenId(item.destinationWalletId, 8, 4)}
                  selectable
                  trailing={
                    <CopyButton
                      compact
                      value={item.destinationWalletId}
                      toastMessage="Destination wallet ID copied"
                    />
                  }
                />
              )}
              {!!item.note && <KeyValueRow label="Note" value={item.note} />}
              <KeyValueRow
                label="Fee"
                value={item.fee === "0" ? "Free (0 ₫)" : formatVnd(item.fee)}
                valueTone={item.fee === "0" ? "success" : "default"}
              />
              {!!item.errorCode && (
                <KeyValueRow
                  label="Reason"
                  value={humanErrorCode(item.errorCode)}
                />
              )}
            </View>

            <Divider />

            <KeyValueRow
              label="Reference ID"
              value={shortenId(item.id, 8, 6)}
              selectable
              trailing={
                <CopyButton
                  compact
                  value={item.id}
                  toastMessage="Reference ID copied"
                />
              }
            />
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  iconCircle: {
    width: 58,
    height: 58,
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
  opName: {
    ...typography.label,
    color: palette.inkSecondary,
  },
  amount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
    textAlign: "center",
  },
  badges: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  kvGroup: {
    gap: spacing.md,
  },
});
