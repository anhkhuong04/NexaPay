import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { CheckCircle2, Clock, Landmark } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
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
  SectionHeader,
  StatusBadge,
} from "../../src/components";
import { operationName, shortenId } from "../../src/formatters";
import { hapticSuccess, hapticWarning } from "../../src/haptics";
import type { Outcome } from "../../src/money-actions";
import type { Command, RecoveryRef } from "../../src/money-contract";
import {
  describe,
  usePersonal,
  useRefreshMoney,
  useSaved,
} from "../../src/personal";
import { useClient } from "../../src/runtime";
import { palette, spacing, typography } from "../../src/theme/tokens";

function PendingCommand({
  item,
  number,
  confirmed,
}: {
  item: RecoveryRef;
  number: number;
  confirmed: (command: Command) => void;
}) {
  const { money } = usePersonal();
  const refresh = useRefreshMoney();
  const [pending, setPending] = useState(false);
  const [checked, setChecked] = useState<Outcome>();
  const [error, setError] = useState<string>();

  async function act(retry: boolean) {
    setPending(true);
    setError(undefined);
    try {
      const result = await (retry ? money.retry(item) : money.check(item));
      setChecked(result);
      if (result.kind === "terminal") {
        hapticSuccess();
        confirmed(result.command);
      }
      if (result.kind === "bank") {
        hapticSuccess();
        router.push({
          pathname: "/bank-operation",
          params: { id: result.operation.operationId },
        });
      }
      if (result.kind === "unknown") {
        hapticWarning();
      }
      if (result.kind !== "unknown" || retry) refresh();
    } catch (failure) {
      hapticWarning();
      setChecked(undefined);
      setError(describe(failure));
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

      {checked?.kind === "unknown" && (
        <Banner tone="warning">
          No result has been observed yet. Check again before starting a new
          command.
        </Banner>
      )}
      {!!error && <Banner tone="error">{error}</Banner>}

      <Button
        label={number === 1 ? "Check status" : `Check status (${number})`}
        pending={pending}
        onPress={() => void act(false)}
      />
      {checked?.kind === "unknown" && money.hasDraft(item) && (
        <Button
          variant="secondary"
          label="Retry same command"
          disabled={pending}
          onPress={() => void act(true)}
        />
      )}
    </Card>
  );
}

export default function Saved() {
  const client = useClient();
  const saved = useSaved();
  const [lastChecked, setLastChecked] = useState<Command>();
  const commits = useInfiniteQuery({
    queryKey: ["commands"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => client.readCommands(pageParam),
    getNextPageParam: (page) => page.nextCursor,
  });

  const refs =
    saved.data?.filter((item) => item.key !== lastChecked?.key) ?? [];
  const commands =
    commits.data?.pages
      .flatMap((page) => page.items)
      .filter((command) => !refs.some((ref) => ref.key === command.key)) ?? [];

  const refreshing =
    (saved.isFetching && !saved.isPending) ||
    (commits.isFetching && !commits.isPending && !commits.isFetchingNextPage);

  return (
    <Screen
      stack
      refreshing={refreshing}
      onRefresh={() => {
        void saved.refetch();
        void commits.refetch();
      }}
    >
      <Button
        variant="secondary"
        label="View bank operations"
        icon={<Landmark size={18} color={palette.brandDeep} />}
        onPress={() => router.push("/bank")}
      />

      {(saved.isPending || commits.isPending) && <CardSkeleton rows={3} />}

      {(saved.isError || commits.isError) && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Reload commands"
              onPress={() => {
                void saved.refetch();
                void commits.refetch();
              }}
            />
          }
        >
          {describe(saved.error ?? commits.error)}
        </Banner>
      )}

      {!!refs.length && (
        <View style={styles.section}>
          <SectionHeader
            title="Needs a status check"
            action={
              <StatusBadge
                label={`${refs.length}`}
                tone="warning"
                icon="clock"
              />
            }
          />
          {refs.map((item, index) => (
            <PendingCommand
              key={item.key}
              item={item}
              number={index + 1}
              confirmed={setLastChecked}
            />
          ))}
        </View>
      )}

      <View style={styles.section}>
        <SectionHeader title="Server-confirmed commands" />
        {commits.isSuccess && !commands.length && !lastChecked && (
          <EmptyState
            icon={
              refs.length > 0 ? (
                <Clock size={24} color={palette.brandMid} />
              ) : (
                <CheckCircle2 size={24} color={palette.successFg} />
              )
            }
            title="No confirmed commands yet"
            description="Commands you confirm will appear here with their authoritative server status."
          />
        )}
        {lastChecked && <CommandReceiptCard command={lastChecked} />}
        {commands
          .filter((item) => item.key !== lastChecked?.key)
          .map((item) => (
            <CommandReceiptCard command={item} key={item.key} />
          ))}
      </View>

      {commits.hasNextPage && (
        <Button
          variant="secondary"
          label="Load more commands"
          pending={commits.isFetchingNextPage}
          onPress={() => void commits.fetchNextPage()}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
  },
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
